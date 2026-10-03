#!/usr/bin/env python3
"""Build the app's lake data tiles from the LAGOS-US data modules.

Joins four LAGOS-US modules on `lagoslakeid` and writes compact binary tiles
the web page loads on demand (only the tile under the user's map pin):

  DEPTH     edi.1043.1     measured max/mean depth
  LOCUS     edi.854.1      names, location, elevation, size and shape
  LIMNO     edi.1439.5     water chemistry -> summer clarity, chlorophyll,
                           phosphorus, trophic state index (TSI), DOC, color
  RESERVOIR edi.1016.2     natural lake vs reservoir, and lake outlines (.gpkg)

Lakes included: every lake with a measured depth OR summer trophic data.

Output
  data/lakes/index.json         tile list, record layout, enum labels, credits
  data/lakes/<lat>_<lon>.bin    one tile per 1-degree cell (see TILE FORMAT)
  build/lakes.json              every lake's attributes (debugging; not shipped)

Usage (from the repository root; standard library only):
  python tools/build_lakes.py
  python tools/build_lakes.py --src reference_only --out data/lakes --debug build

All source data is CC BY 4.0, Cheruvelil, Soranno et al., LAGOS-US.

TILE FORMAT (little-endian)
  0   4 bytes   magic "LKT1"
  4   u16       format version
  6   u16       lake count
  8   u32       string table byte length (UTF-8, entries separated by NUL)
  12  u32       outline blob byte length
  16  ...       string table, then zero padding to a 4-byte boundary
  ..  ...       lake records (layout in index.json "record"), lake count of them
  ..  ...       outline blob

  Outline for one lake, at its record's outline offset:
    u16 ring count, then for each ring:
      u32 point count, i32 lat0, i32 lon0 (degrees * 1e5),
      then (count - 1) pairs of i16 dLat, i16 dLon (also * 1e5)
  Rings include islands; use the even-odd rule for point-in-lake tests.
"""

import argparse
import collections
import csv
import datetime
import json
import math
import os
import sqlite3
import statistics
import struct
import sys
import time

FORMAT_VERSION = 1
TILE_DEGREES = 1
SUMMER_MONTHS = ('06', '07', '08', '09')   # Carlson TSI uses summer samples
FIRST_YEAR = '2000'                         # older samples may predate restorations
SIMPLIFY_TOLERANCE_M = 20                   # outline simplification (Douglas-Peucker)
MIN_RING_AREA_M2 = 5000                     # drop islands and lake parts under 0.5 ha
COORD_SCALE = 1e5                           # outline coordinates: 1e-5 degree (~1 m)
NONE16 = 0xFFFF

SOURCES = {
    'depth': 'edi.1043.1/lake_depth.csv',
    'info': 'edi.854.1 LAGOS-US LOCUS/lake_information.csv',
    'shape': 'edi.854.1 LAGOS-US LOCUS/lake_characteristics.csv',
    'reservoir': 'edi.1016.2 LAGOS_US_RESERVOIR/lake_reservoir.csv',
    'outlines': 'edi.1016.2 LAGOS_US_RESERVOIR/LAGOS_US_RESERVOIR.gpkg',
    'limno': 'edi.1439.5 LAGOS-US LIMNO/chemistry_limno.csv',
}

CREDITS = [
    'LAGOS-US DEPTH v1.0, EDI doi:10.6073/pasta/64ddc4d04661d9aef4bd702dc5d8984f',
    'LAGOS-US LOCUS v1.0, EDI package edi.854.1',
    'LAGOS-US LIMNO v5, EDI package edi.1439.5',
    'LAGOS-US RESERVOIR v2, EDI package edi.1016.2',
    'Licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)',
]

ENUMS = {
    'reservoir': ['', 'NL', 'RSVR_A', 'RSVR_B'],
    'connectivity': ['', 'Isolated', 'Headwater', 'Drainage', 'DrainageLk', 'Terminal', 'TerminalLk'],
}

# Record layout, in file order: (field, struct code). Floats are NaN when missing,
# string indexes are 0xFFFF when missing, enums are 0 when unknown.
RECORD = [
    ('id', 'I'),
    ('lat', 'f'), ('lon', 'f'),
    ('name', 'H'), ('state', 'H'), ('county', 'H'),           # string table indexes
    ('elevationM', 'f'),
    ('maxDepthM', 'f'), ('meanDepthM', 'f'),
    ('areaHa', 'f'), ('perimeterM', 'f'),
    ('lengthM', 'f'), ('widthM', 'f'), ('meanWidthM', 'f'),   # convex-hull length/width ~ fetch
    ('shorelineDev', 'f'),
    ('secchiM', 'f'), ('chlaUgL', 'f'), ('tpUgL', 'f'), ('tsi', 'f'),
    ('docMgL', 'f'), ('colorPcu', 'f'),
    ('nSecchi', 'H'), ('nChla', 'H'), ('nTp', 'H'),
    ('yearFirst', 'H'), ('yearLast', 'H'),
    ('reservoir', 'B'), ('connectivity', 'B'), ('glaciated', 'B'), ('pad', 'B'),
    ('outlineOffset', 'I'),                                     # into the outline blob; 0xFFFFFFFF = none
]
RECORD_STRUCT = struct.Struct('<' + ''.join(code for _, code in RECORD))


def log(msg):
    print(msg, flush=True)


def num(value):
    if value in ('', 'NA', 'NULL', None):
        return None
    try:
        v = float(value)
    except ValueError:
        return None
    return v if math.isfinite(v) else None


# --- Albers equal-area (EPSG:5070, NAD83 / Conus Albers) -> lat/lon -------------
# Snyder, Map Projections: A Working Manual (USGS PP 1395), ellipsoidal inverse.
class ConusAlbers:
    def __init__(self):
        a, f = 6378137.0, 1 / 298.257222101            # GRS80
        self.a, self.e2 = a, 2 * f - f * f
        self.e = math.sqrt(self.e2)
        rad = math.radians
        phi0, phi1, phi2, self.lon0 = rad(23.0), rad(29.5), rad(45.5), rad(-96.0)
        m1, m2 = self._m(phi1), self._m(phi2)
        q0, q1, q2 = self._q(phi0), self._q(phi1), self._q(phi2)
        self.n = (m1 * m1 - m2 * m2) / (q2 - q1)
        self.C = m1 * m1 + self.n * q1
        self.rho0 = a * math.sqrt(self.C - self.n * q0) / self.n

    def _m(self, phi):
        s = math.sin(phi)
        return math.cos(phi) / math.sqrt(1 - self.e2 * s * s)

    def _q(self, phi):
        s, e = math.sin(phi), self.e
        return (1 - self.e2) * (s / (1 - self.e2 * s * s) - (1 / (2 * e)) * math.log((1 - e * s) / (1 + e * s)))

    def inverse(self, x, y):
        n, e, e2 = self.n, self.e, self.e2
        dy = self.rho0 - y
        rho = math.hypot(x, dy)
        theta = math.atan2(x, dy)
        q = (self.C - (rho * n / self.a) ** 2) / n
        phi = math.asin(max(-1.0, min(1.0, q / 2)))
        for _ in range(8):
            s = math.sin(phi)
            step = ((1 - e2 * s * s) ** 2 / (2 * math.cos(phi))) * (
                q / (1 - e2) - s / (1 - e2 * s * s) + (1 / (2 * e)) * math.log((1 - e * s) / (1 + e * s)))
            phi += step
            if abs(step) < 1e-12:
                break
        return math.degrees(phi), math.degrees(self.lon0 + theta / n)


# --- GeoPackage geometry -> rings ------------------------------------------------
def parse_gpkg_rings(blob):
    """Returns the rings (lists of (x, y)) of a GeoPackage (multi)polygon."""
    if blob[:2] != b'GP':
        raise ValueError('not a GeoPackage geometry')
    flags = blob[3]
    envelope_bytes = (0, 32, 48, 48, 64)[(flags >> 1) & 7]
    return parse_wkb_rings(memoryview(blob)[8 + envelope_bytes:])


def parse_wkb_rings(buf):
    rings = []

    def geometry(pos):
        order = '<' if buf[pos] == 1 else '>'
        gtype = struct.unpack_from(order + 'I', buf, pos + 1)[0]
        pos += 5
        has_z = bool(gtype & 0x80000000) or (gtype % 10000) // 1000 in (1, 3)
        has_m = bool(gtype & 0x40000000) or (gtype % 10000) // 1000 in (2, 3)
        base = (gtype & 0x0FFFFFFF) % 1000
        dims = 2 + has_z + has_m
        if base == 3:                                  # Polygon
            nrings = struct.unpack_from(order + 'I', buf, pos)[0]
            pos += 4
            for _ in range(nrings):
                npts = struct.unpack_from(order + 'I', buf, pos)[0]
                pos += 4
                coords = struct.unpack_from(order + 'd' * (npts * dims), buf, pos)
                pos += 8 * npts * dims
                rings.append([(coords[i], coords[i + 1]) for i in range(0, npts * dims, dims)])
            return pos
        if base == 6:                                  # MultiPolygon
            nparts = struct.unpack_from(order + 'I', buf, pos)[0]
            pos += 4
            for _ in range(nparts):
                pos = geometry(pos)
            return pos
        raise ValueError(f'unsupported WKB geometry type {gtype}')

    geometry(0)
    return rings


def ring_area(ring):
    total = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        total += x1 * y2 - x2 * y1
    return abs(total) / 2


def simplify(points, tolerance):
    """Douglas-Peucker (iterative) on a closed ring in projected metres."""
    if len(points) <= 4:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    tol2 = tolerance * tolerance
    while stack:
        start, end = stack.pop()
        (x1, y1), (x2, y2) = points[start], points[end]
        dx, dy = x2 - x1, y2 - y1
        seg2 = dx * dx + dy * dy
        best, best_i = -1.0, -1
        for i in range(start + 1, end):
            px, py = points[i]
            if seg2 == 0:
                d2 = (px - x1) ** 2 + (py - y1) ** 2
            else:
                t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / seg2))
                d2 = (px - x1 - t * dx) ** 2 + (py - y1 - t * dy) ** 2
            if d2 > best:
                best, best_i = d2, i
        if best > tol2:
            keep[best_i] = True
            stack.append((start, best_i))
            stack.append((best_i, end))
    out = [p for p, k in zip(points, keep) if k]
    # A closed ring needs at least a triangle; fall back to the original otherwise
    return out if len(out) >= 4 else points


def encode_outline(rings_latlon):
    """Encodes rings of (lat, lon) into the tile outline format."""
    parts = [struct.pack('<H', len(rings_latlon))]
    for ring in rings_latlon:
        pts = [(round(lat * COORD_SCALE), round(lon * COORD_SCALE)) for lat, lon in ring]
        # Split any step too large for an int16 delta into smaller steps
        expanded = [pts[0]]
        for lat, lon in pts[1:]:
            plat, plon = expanded[-1]
            steps = max(1, math.ceil(max(abs(lat - plat), abs(lon - plon)) / 32000))
            for k in range(1, steps + 1):
                expanded.append((plat + round((lat - plat) * k / steps), plon + round((lon - plon) * k / steps)))
        parts.append(struct.pack('<Iii', len(expanded), *expanded[0]))
        deltas = []
        for (a_lat, a_lon), (b_lat, b_lon) in zip(expanded, expanded[1:]):
            deltas.extend((b_lat - a_lat, b_lon - a_lon))
        parts.append(struct.pack('<' + 'h' * len(deltas), *deltas))
    return b''.join(parts)


def decode_outline(blob, offset):
    """Inverse of encode_outline (used to verify the build)."""
    (nrings,) = struct.unpack_from('<H', blob, offset)
    pos = offset + 2
    rings = []
    for _ in range(nrings):
        npts, lat, lon = struct.unpack_from('<Iii', blob, pos)
        pos += 12
        ring = [(lat, lon)]
        deltas = struct.unpack_from('<' + 'h' * (2 * (npts - 1)), blob, pos)
        pos += 4 * (npts - 1)
        for i in range(0, len(deltas), 2):
            lat += deltas[i]
            lon += deltas[i + 1]
            ring.append((lat, lon))
        rings.append([(a / COORD_SCALE, b / COORD_SCALE) for a, b in ring])
    return rings


def point_in_rings(lat, lon, rings):
    inside = False
    for ring in rings:
        for (lat1, lon1), (lat2, lon2) in zip(ring, ring[1:] + ring[:1]):
            if (lat1 > lat) != (lat2 > lat):
                cross_lon = lon1 + (lat - lat1) * (lon2 - lon1) / (lat2 - lat1)
                if lon < cross_lon:
                    inside = not inside
    return inside


# --- Source readers ----------------------------------------------------------------
def read_depth(path):
    depth = {}
    with open(path, encoding='utf-8', newline='') as f:
        for row in csv.DictReader(f):
            depth[row['lagoslakeid']] = {
                'maxDepthM': num(row['lake_maxdepth_m']),
                'meanDepthM': num(row['lake_meandepth_m']),
                'areaHa': num(row['lake_waterarea_ha']),
                'lat': num(row['lake_lat_decdeg']),
                'lon': num(row['lake_lon_decdeg']),
            }
    return depth


def read_limno(path):
    """Summer (Jun-Sep, 2000+) medians of clarity, chlorophyll and phosphorus;
    DOC and color medians from any month (2000+)."""
    trophic = {'secchi_m', 'chla_ugl', 'tp_ugl'}
    other = {'doc_mgl', 'colort_pcu', 'colora_pcu'}
    values = collections.defaultdict(lambda: collections.defaultdict(list))
    years = collections.defaultdict(list)
    rows = 0
    with open(path, encoding='utf-8', newline='') as f:
        reader = csv.reader(f)
        header = next(reader)
        i_lake, i_date = header.index('lagoslakeid'), header.index('sample_date')
        i_param, i_value = header.index('parameter_name'), header.index('parameter_value')
        for row in reader:
            rows += 1
            param, date = row[i_param], row[i_date]
            if date[:4] < FIRST_YEAR:
                continue
            is_trophic = param in trophic
            if not (is_trophic or param in other):
                continue
            if is_trophic and date[5:7] not in SUMMER_MONTHS:
                continue
            v = num(row[i_value])
            if v is None or v <= 0:
                continue
            values[row[i_lake]][param].append(v)
            if is_trophic:
                years[row[i_lake]].append(int(date[:4]))

    result = {}
    for lake, params in values.items():
        med = {p: statistics.median(v) for p, v in params.items()}
        parts = []
        if 'secchi_m' in med:
            parts.append(60 - 14.41 * math.log(med['secchi_m']))
        if 'chla_ugl' in med:
            parts.append(9.81 * math.log(med['chla_ugl']) + 30.6)
        if 'tp_ugl' in med:
            parts.append(14.42 * math.log(med['tp_ugl']) + 4.15)
        yrs = years.get(lake)
        result[lake] = {
            'secchiM': med.get('secchi_m'), 'chlaUgL': med.get('chla_ugl'), 'tpUgL': med.get('tp_ugl'),
            'tsi': sum(parts) / len(parts) if parts else None,
            'docMgL': med.get('doc_mgl'),
            'colorPcu': med.get('colort_pcu', med.get('colora_pcu')),   # true color preferred
            'nSecchi': len(params.get('secchi_m', [])), 'nChla': len(params.get('chla_ugl', [])),
            'nTp': len(params.get('tp_ugl', [])),
            'yearFirst': min(yrs) if yrs else None, 'yearLast': max(yrs) if yrs else None,
        }
    return result, rows


def read_selected(path, ids, fields):
    """Reads the given columns for the selected lakes from a large CSV."""
    out = {}
    with open(path, encoding='utf-8', newline='') as f:
        for row in csv.DictReader(f):
            lake = row['lagoslakeid']
            if lake in ids:
                out[lake] = {k: row[k] for k in fields}
    return out


def read_outlines(path, ids, albers):
    """Simplified lake outlines as (lat, lon) rings, plus point counts before/after."""
    db = sqlite3.connect(f'file:{path}?mode=ro', uri=True)
    table = db.execute("SELECT table_name FROM gpkg_contents WHERE data_type = 'features'").fetchone()[0]
    geom_col = db.execute('SELECT column_name FROM gpkg_geometry_columns WHERE table_name = ?', (table,)).fetchone()[0]
    outlines, before, after = {}, 0, 0
    wanted = {int(i) for i in ids}
    for lake, blob in db.execute(f'SELECT lagoslakeid, "{geom_col}" FROM "{table}"'):
        if lake is None or blob is None:
            continue
        lake = int(lake)                               # the column may be stored as a float
        if lake not in wanted:
            continue
        rings = [r for r in parse_gpkg_rings(blob) if len(r) >= 4]
        if not rings:
            continue
        largest = max(rings, key=ring_area)
        kept = [r for r in rings if r is largest or ring_area(r) >= MIN_RING_AREA_M2]
        out = []
        for ring in kept:
            before += len(ring)
            simple = simplify(ring, SIMPLIFY_TOLERANCE_M)
            after += len(simple)
            out.append([albers.inverse(x, y) for x, y in simple])
        outlines[str(lake)] = out
    db.close()
    return outlines, before, after


# --- Assembly ------------------------------------------------------------------------
def build_lakes(src):
    paths = {k: os.path.join(src, v) for k, v in SOURCES.items()}
    for key, path in paths.items():
        if not os.path.exists(path):
            sys.exit(f'Missing {key} source: {path}')

    t0 = time.time()
    depth = read_depth(paths['depth'])
    log(f'DEPTH: {len(depth):,} lakes')
    limno, limno_rows = read_limno(paths['limno'])
    with_trophic = {k for k, v in limno.items() if v['tsi'] is not None}
    log(f'LIMNO: scanned {limno_rows:,} rows; {len(with_trophic):,} lakes with summer trophic data')

    ids = set(depth) | with_trophic
    log(f'Selected lakes (depth or trophic): {len(ids):,}')

    info = read_selected(paths['info'], ids, [
        'lake_namegnis', 'lake_namelagos', 'lake_lat_decdeg', 'lake_lon_decdeg',
        'lake_elevation_m', 'lake_centroidstate', 'lake_county'])
    shape = read_selected(paths['shape'], ids, [
        'lake_waterarea_ha', 'lake_perimeter_m', 'lake_shorelinedevfactor', 'lake_mbgconhull_length_m',
        'lake_mbgconhull_width_m', 'lake_meanwidth_m', 'lake_connectivity_class', 'lake_glaciatedlatewisc'])
    reservoir = read_selected(paths['reservoir'], ids, ['lake_rsvr_class'])
    log(f'LOCUS: {len(info):,} info, {len(shape):,} shape; RESERVOIR: {len(reservoir):,} rows  ({time.time() - t0:.0f}s)')

    log('Reading and simplifying outlines (this is the slow part)...')
    outlines, pts_before, pts_after = read_outlines(paths['outlines'], ids, ConusAlbers())
    log(f'Outlines: {len(outlines):,} lakes, {pts_before:,} -> {pts_after:,} points  ({time.time() - t0:.0f}s)')

    lakes = []
    for lake in ids:
        i, s, d, l = info.get(lake, {}), shape.get(lake, {}), depth.get(lake, {}), limno.get(lake, {})
        lat = num(i.get('lake_lat_decdeg')) or d.get('lat')
        lon = num(i.get('lake_lon_decdeg')) or d.get('lon')
        if lat is None or lon is None:
            continue
        name = i.get('lake_namegnis')
        if name in (None, '', 'NA', 'NULL'):
            name = i.get('lake_namelagos')
        rec = {
            'id': int(lake), 'lat': lat, 'lon': lon,
            'name': None if name in (None, '', 'NA', 'NULL') else name,
            'state': i.get('lake_centroidstate') or None,
            'county': i.get('lake_county') if i.get('lake_county') not in (None, '', 'NA', 'NULL') else None,
            'elevationM': num(i.get('lake_elevation_m')),
            'maxDepthM': d.get('maxDepthM'), 'meanDepthM': d.get('meanDepthM'),
            'areaHa': num(s.get('lake_waterarea_ha')) or d.get('areaHa'),
            'perimeterM': num(s.get('lake_perimeter_m')),
            'lengthM': num(s.get('lake_mbgconhull_length_m')),
            'widthM': num(s.get('lake_mbgconhull_width_m')),
            'meanWidthM': num(s.get('lake_meanwidth_m')),
            'shorelineDev': num(s.get('lake_shorelinedevfactor')),
            'reservoir': reservoir.get(lake, {}).get('lake_rsvr_class') or '',
            'connectivity': s.get('lake_connectivity_class') if s.get('lake_connectivity_class') in ENUMS['connectivity'] else '',
            'glaciated': 1 if s.get('lake_glaciatedlatewisc') == 'Glaciated' else 0,
        }
        for key in ('secchiM', 'chlaUgL', 'tpUgL', 'tsi', 'docMgL', 'colorPcu',
                    'nSecchi', 'nChla', 'nTp', 'yearFirst', 'yearLast'):
            rec[key] = l.get(key)
        rec['outline'] = outlines.get(lake)
        lakes.append(rec)
    lakes.sort(key=lambda r: (r['lat'], r['lon']))
    return lakes, pts_before, pts_after


def tile_key(lat, lon):
    return f'{math.floor(lat / TILE_DEGREES) * TILE_DEGREES}_{math.floor(lon / TILE_DEGREES) * TILE_DEGREES}'


def lake_tiles(rec):
    """Every tile the lake's outline touches (just its center tile without an outline)."""
    if not rec['outline']:
        return {tile_key(rec['lat'], rec['lon'])}
    lats = [p[0] for ring in rec['outline'] for p in ring]
    lons = [p[1] for ring in rec['outline'] for p in ring]
    keys = set()
    for la in range(math.floor(min(lats)), math.floor(max(lats)) + 1, TILE_DEGREES):
        for lo in range(math.floor(min(lons)), math.floor(max(lons)) + 1, TILE_DEGREES):
            keys.add(f'{la}_{lo}')
    return keys


def f32(v):
    return float('nan') if v is None else float(v)


def u16(v):
    return NONE16 if v is None else max(0, min(NONE16 - 1, int(v)))


def encode_tile(members):
    strings, string_index = [], {}

    def sidx(s):
        if s is None:
            return NONE16
        if s not in string_index:
            string_index[s] = len(strings)
            strings.append(s)
        return string_index[s]

    outline_blob = bytearray()
    records = bytearray()
    for r in sorted(members, key=lambda r: r['id']):
        offset = 0xFFFFFFFF
        if r['outline']:
            offset = len(outline_blob)
            outline_blob += encode_outline(r['outline'])
        values = {
            'id': r['id'], 'lat': r['lat'], 'lon': r['lon'],
            'name': sidx(r['name']), 'state': sidx(r['state']), 'county': sidx(r['county']),
            'elevationM': f32(r['elevationM']), 'maxDepthM': f32(r['maxDepthM']), 'meanDepthM': f32(r['meanDepthM']),
            'areaHa': f32(r['areaHa']), 'perimeterM': f32(r['perimeterM']),
            'lengthM': f32(r['lengthM']), 'widthM': f32(r['widthM']), 'meanWidthM': f32(r['meanWidthM']),
            'shorelineDev': f32(r['shorelineDev']),
            'secchiM': f32(r['secchiM']), 'chlaUgL': f32(r['chlaUgL']), 'tpUgL': f32(r['tpUgL']), 'tsi': f32(r['tsi']),
            'docMgL': f32(r['docMgL']), 'colorPcu': f32(r['colorPcu']),
            'nSecchi': u16(r['nSecchi']), 'nChla': u16(r['nChla']), 'nTp': u16(r['nTp']),
            'yearFirst': u16(r['yearFirst']), 'yearLast': u16(r['yearLast']),
            'reservoir': ENUMS['reservoir'].index(r['reservoir']) if r['reservoir'] in ENUMS['reservoir'] else 0,
            'connectivity': ENUMS['connectivity'].index(r['connectivity']),
            'glaciated': r['glaciated'], 'pad': 0,
            'outlineOffset': offset,
        }
        records += RECORD_STRUCT.pack(*(values[name] for name, _ in RECORD))

    string_bytes = '\0'.join(strings).encode('utf-8')
    padding = (-len(string_bytes)) % 4
    header = b'LKT1' + struct.pack('<HHII', FORMAT_VERSION, len(members), len(string_bytes), len(outline_blob))
    return header + string_bytes + b'\0' * padding + bytes(records) + bytes(outline_blob)


def decode_tile(data):
    """Reads a tile back (verifies the format the app will read)."""
    assert data[:4] == b'LKT1'
    version, count, slen, olen = struct.unpack_from('<HHII', data, 4)
    strings = data[16:16 + slen].decode('utf-8').split('\0') if slen else []
    pos = 16 + slen + (-slen) % 4
    lakes = []
    for _ in range(count):
        values = dict(zip((n for n, _ in RECORD), RECORD_STRUCT.unpack_from(data, pos)))
        pos += RECORD_STRUCT.size
        values['name'] = strings[values['name']] if values['name'] != NONE16 else None
        lakes.append(values)
    blob = data[pos:pos + olen]
    for lake in lakes:
        lake['rings'] = decode_outline(blob, lake['outlineOffset']) if lake['outlineOffset'] != 0xFFFFFFFF else []
    return lakes


def write_outputs(lakes, out_dir, debug_dir):
    os.makedirs(out_dir, exist_ok=True)
    for name in os.listdir(out_dir):                     # remove tiles from a previous build
        if name.endswith('.bin'):
            os.remove(os.path.join(out_dir, name))

    tiles = collections.defaultdict(list)
    for rec in lakes:
        for key in lake_tiles(rec):
            tiles[key].append(rec)

    tile_info = {}
    for key, members in sorted(tiles.items()):
        data = encode_tile(members)
        with open(os.path.join(out_dir, f'{key}.bin'), 'wb') as f:
            f.write(data)
        tile_info[key] = {'lakes': len(members), 'bytes': len(data)}

    index = {
        'format': 'LKT1', 'version': FORMAT_VERSION,
        'built': datetime.date.today().isoformat(),
        'tileDegrees': TILE_DEGREES, 'coordScale': COORD_SCALE,
        'record': [{'name': n, 'type': c} for n, c in RECORD],
        'recordSize': RECORD_STRUCT.size,
        'enums': ENUMS,
        'units': {'depth': 'm', 'area': 'ha', 'length': 'm', 'elevation': 'm',
                  'secchi': 'm', 'chla': 'ug/L', 'tp': 'ug/L', 'doc': 'mg/L', 'color': 'PCU'},
        'notes': ('Trophic values are medians of Jun-Sep samples from ' + FIRST_YEAR + ' on; '
                  'tsi is the mean of the Carlson TSI from clarity, chlorophyll and phosphorus.'),
        'credits': CREDITS,
        'tiles': tile_info,
    }
    with open(os.path.join(out_dir, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, indent=1)

    os.makedirs(debug_dir, exist_ok=True)
    debug = [{k: (round(v, 4) if isinstance(v, float) else v) for k, v in r.items() if k != 'outline'}
             | {'outlinePoints': sum(len(x) for x in r['outline']) if r['outline'] else 0}
             for r in lakes]
    with open(os.path.join(debug_dir, 'lakes.json'), 'w', encoding='utf-8') as f:
        json.dump(debug, f, indent=1)
    return tile_info


# --- Report ----------------------------------------------------------------------------
CHECKS = [
    # name, a point on the lake, expected (TSI, max depth ft) for eyeballing
    ('Geneva Lake, WI', 42.567, -88.504, '~38, 135 ft'),
    ('Delavan Lake, WI', 42.61, -88.60, '~52, 56 ft'),
    ('Mille Lacs, MN (west pin)', 46.2221, -93.7019, '~46, 43 ft'),
    ('Lake Vermilion, MN', 47.86, -92.30, '~46, 44-76 ft'),
    ('Lake Mendota, WI', 43.105, -89.42, '~56, 83 ft'),
]


def report(lakes, tile_info, out_dir, pts_before, pts_after):
    def count(pred):
        return sum(1 for r in lakes if pred(r))

    total_bytes = sum(t['bytes'] for t in tile_info.values())
    sizes = sorted(t['bytes'] for t in tile_info.values())
    log('\n=== Report ===')
    log(f'Lakes: {len(lakes):,}')
    log(f'  named: {count(lambda r: r["name"]):,}')
    log(f'  max depth: {count(lambda r: r["maxDepthM"] is not None):,}   mean depth: {count(lambda r: r["meanDepthM"] is not None):,}')
    log(f'  TSI: {count(lambda r: r["tsi"] is not None):,}   DOC or color: {count(lambda r: r["docMgL"] or r["colorPcu"]):,}')
    log(f'  reservoir class: {count(lambda r: r["reservoir"]):,}   outlines: {count(lambda r: r["outline"]):,}')
    log(f'Outline points: {pts_before:,} -> {pts_after:,} after {SIMPLIFY_TOLERANCE_M} m simplification')
    log(f'Tiles: {len(tile_info):,}, total {total_bytes / 1024:,.0f} KB; '
        f'median {sizes[len(sizes) // 2] / 1024:,.1f} KB, largest {sizes[-1] / 1024:,.1f} KB')

    log('\nSpot checks (pin -> lake found by outline in the written tile):')
    for name, lat, lon, expect in CHECKS:
        path = os.path.join(out_dir, f'{tile_key(lat, lon)}.bin')
        if not os.path.exists(path):
            log(f'  {name}: no tile')
            continue
        with open(path, 'rb') as f:
            found = [l for l in decode_tile(f.read()) if l['rings'] and point_in_rings(lat, lon, l['rings'])]
        if not found:
            log(f'  {name}: pin is not inside any lake outline')
            continue
        l = min(found, key=lambda x: x['areaHa'])
        depth = f'{l["maxDepthM"] * 3.281:.0f} ft' if math.isfinite(l['maxDepthM']) else 'no depth'
        tsi = f'{l["tsi"]:.1f}' if math.isfinite(l['tsi']) else 'no TSI'
        log(f'  {name}: {l["name"]} (id {l["id"]}) TSI {tsi}, {depth}, {l["areaHa"] * 2.471:,.0f} acres, '
            f'{sum(len(r) for r in l["rings"])} outline points   [expected {expect}]')


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--src', default=os.path.join(root, 'reference_only'), help='folder holding the LAGOS-US downloads')
    parser.add_argument('--out', default=os.path.join(root, 'data', 'lakes'), help='tile output folder')
    parser.add_argument('--debug', default=os.path.join(root, 'build'), help='folder for lakes.json (not shipped)')
    args = parser.parse_args()

    t0 = time.time()
    lakes, pts_before, pts_after = build_lakes(args.src)
    tile_info = write_outputs(lakes, args.out, args.debug)
    report(lakes, tile_info, args.out, pts_before, pts_after)
    log(f'\nDone in {time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
