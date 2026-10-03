#!/usr/bin/env python3
"""Export the attribute tables of an Esri file geodatabase (.gdb) to CSV.

Standard library only. Reads the attribute (non-geometry) fields of every user table;
geometry, raster and binary fields are skipped. Based on the openly documented
FileGDB v10 table layout (GDAL's OpenFileGDB driver notes).

Usage:
  python tools/read_filegdb.py path/to/data.gdb [output_folder]

Writes one <table>.csv per table (default output folder: <gdb>_csv next to the .gdb)
and prints each table's name, row count and columns.
"""

import csv
import datetime
import os
import struct
import sys

# Field types
INT16, INT32, FLOAT32, FLOAT64, STRING, DATETIME, OBJECTID, GEOMETRY, BINARY, RASTER, \
    GUID, GLOBALID, XML, INT64, DATE, TIME, DATETIME_OFFSET = range(17)
EPOCH = datetime.datetime(1899, 12, 30)


class Reader:
    def __init__(self, data, pos=0):
        self.data, self.pos = data, pos

    def take(self, fmt):
        values = struct.unpack_from('<' + fmt, self.data, self.pos)
        self.pos += struct.calcsize('<' + fmt)
        return values[0] if len(values) == 1 else values

    def raw(self, n):
        out = self.data[self.pos:self.pos + n]
        self.pos += n
        return out

    def varuint(self):
        shift, value = 0, 0
        while True:
            b = self.data[self.pos]
            self.pos += 1
            value |= (b & 0x7F) << shift
            if not b & 0x80:
                return value
            shift += 7

    def utf16(self, chars):
        return self.raw(chars * 2).decode('utf-16-le')


def read_fields(r):
    """Field descriptions; returns a list of (name, type, nullable)."""
    r.take('i')                       # header size
    version = r.take('i')
    r.take('I')                       # flags / geometry type
    count = r.take('h')
    fields = []
    for _ in range(count):
        name = r.utf16(r.take('B'))
        r.utf16(r.take('B'))          # alias
        ftype = r.take('B')
        nullable = True
        if ftype == OBJECTID:
            r.take('BB')
            nullable = False
        elif ftype == STRING:
            r.take('I')               # max length
            flag = r.take('B')
            nullable = bool(flag & 1)
            if flag & 4:
                r.raw(r.varuint())    # default value
        elif ftype == GEOMETRY:
            raise NotImplementedError('geometry fields are not supported by this reader')
        elif ftype in (BINARY, XML):
            r.take('B')
            nullable = bool(r.take('B') & 1)
        elif ftype == RASTER:
            raise NotImplementedError('raster fields are not supported by this reader')
        elif ftype in (GUID, GLOBALID):
            r.take('B')
            nullable = bool(r.take('B') & 1)
        else:                         # numbers, dates
            r.take('B')               # width
            flag = r.take('B')
            nullable = bool(flag & 1)
            if flag & 4:
                r.raw(r.take('B'))    # default value
        fields.append((name, ftype, nullable))
    return fields, version


def read_value(r, ftype):
    if ftype == INT16:
        return r.take('h')
    if ftype == INT32:
        return r.take('i')
    if ftype == FLOAT32:
        return r.take('f')
    if ftype == FLOAT64:
        return r.take('d')
    if ftype in (STRING, XML):
        return r.raw(r.varuint()).decode('utf-8', errors='replace')
    if ftype in (DATETIME, DATE):
        days = r.take('d')
        return (EPOCH + datetime.timedelta(days=days)).isoformat(sep=' ')
    if ftype == TIME:
        return str(datetime.timedelta(days=r.take('d')))
    if ftype == DATETIME_OFFSET:
        days, minutes = r.take('dh')
        return (EPOCH + datetime.timedelta(days=days)).isoformat(sep=' ') + f' {minutes:+d}min'
    if ftype in (GUID, GLOBALID):
        b = r.raw(16)
        return '{%08X-%04X-%04X-%s-%s}' % (*struct.unpack('<IHH', b[:8]), b[8:10].hex().upper(), b[10:].hex().upper())
    if ftype == INT64:
        return r.take('q')
    if ftype == BINARY:
        r.raw(r.varuint())
        return None
    raise ValueError(f'unsupported field type {ftype}')


def read_offsets(path):
    """Row offsets from the .gdbtablx index (0 = deleted row)."""
    data = open(path, 'rb').read()
    _, blocks, rows, size = struct.unpack_from('<4i', data, 0)
    offsets = []
    pos = 16
    for _ in range(rows):
        offsets.append(int.from_bytes(data[pos:pos + size], 'little'))
        pos += size
    return offsets


def read_table(gdb, number):
    """Returns (field names, rows) for table a<number>.gdbtable."""
    base = os.path.join(gdb, f'a{number:08x}')
    data = open(base + '.gdbtable', 'rb').read()
    field_offset = struct.unpack_from('<q', data, 32)[0]
    fields, _ = read_fields(Reader(data, field_offset))
    stored = [f for f in fields if f[1] != OBJECTID]          # the object ID isn't stored in rows
    nullable_count = sum(1 for f in stored if f[2])
    null_bytes = (nullable_count + 7) // 8

    rows = []
    for object_id, offset in enumerate(read_offsets(base + '.gdbtablx'), start=1):
        if not offset:
            continue
        r = Reader(data, offset)
        r.take('i')                                            # row size
        nulls = r.raw(null_bytes)
        row, bit = {}, 0
        for name, ftype, nullable in fields:
            if ftype == OBJECTID:
                row[name] = object_id
                continue
            is_null = False
            if nullable:
                is_null = bool(nulls[bit >> 3] & (1 << (bit & 7)))
                bit += 1
            row[name] = None if is_null else read_value(r, ftype)
        rows.append(row)
    return [f[0] for f in fields if f[1] not in (BINARY,)], rows


def list_tables(gdb):
    """User tables from the GDB_SystemCatalog (table 1): {name: number}."""
    _, rows = read_table(gdb, 1)
    tables = {}
    for row in rows:
        name = row.get('Name')
        if name and not name.startswith('GDB_') and os.path.exists(os.path.join(gdb, f'a{row["ID"]:08x}.gdbtable')):
            tables[name] = row['ID']
    return tables


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    gdb = sys.argv[1].rstrip('/\\')
    out_dir = sys.argv[2] if len(sys.argv) > 2 else gdb + '_csv'
    os.makedirs(out_dir, exist_ok=True)
    for name, number in sorted(list_tables(gdb).items()):
        try:
            columns, rows = read_table(gdb, number)
        except NotImplementedError as e:
            print(f'{name}: skipped ({e})')
            continue
        path = os.path.join(out_dir, f'{name}.csv')
        with open(path, 'w', encoding='utf-8', newline='') as f:
            writer = csv.DictWriter(f, fieldnames=columns, extrasaction='ignore')
            writer.writeheader()
            writer.writerows(rows)
        print(f'{name}: {len(rows):,} rows -> {path}')
        print(f'    columns: {", ".join(columns)}')


if __name__ == '__main__':
    main()
