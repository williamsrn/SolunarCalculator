#!/usr/bin/env python3
"""Build the app's lake data tiles from the LAGOS-US data modules.

Joins four LAGOS-US modules on `lagoslakeid` and writes compact binary tiles
the web page loads on demand (only the tile under the user's map pin):

  DEPTH     edi.1043.1     measured max/mean depth
  LOCUS     edi.854.1      names, location, elevation, size and shape
  LIMNO     edi.1439.5     water chemistry -> summer clarity, chlorophyll,
                           phosphorus, trophic state index (TSI), DOC, color
  RESERVOIR edi.1016.2     natural lake vs reservoir, and lake outlines (.gpkg)

Lakes included (--include):
  data     every lake with a measured depth OR summer trophic data (23,533)
  named10  the data lakes plus every named lake of 10 acres or more (default)
  all10    the data lakes plus every lake of 10 acres or more
  all      every LAGOS lake (479,950)
named10 and all10 also take every lake with MidFish fish surveys in data/fish (--fish;
built by tools/build_fish.py, which reads LOCUS itself), so a pin on any surveyed lake
finds it even when it is unnamed or under 10 acres.
Lakes without depth or trophic data still get their name, place, size, shape and
outline; their depth and trophic fields are left missing (NaN / 0xFFFF).

Output
  data/lakes/index.json         tile list, record layout, enum labels, credits
  data/lakes/<lat>_<lon>.bin    one tile per 1-degree cell (see TILE FORMAT)
  build/lakes.json              every lake's attributes (debugging; not shipped)

Usage (from the repository root; standard library only):
  python tools/build_lakes.py
  python tools/build_lakes.py --src reference_only --out data/lakes --debug build
  python tools/build_lakes.py --include data       # only the lakes with depth or water quality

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
import gzip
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
MIN_AREA_HA = 10 / 2.4710538                # 10 acres, for the named10 and all10 rules
INCLUDE_RULES = ('data', 'named10', 'all10', 'all')
MISSING = (None, '', 'NA', 'NULL')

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


def lake_name(gnis, lagos):
    """The GNIS name, else the LAGOS name, else None."""
    if gnis not in MISSING:
        return gnis
    return None if lagos in MISSING else lagos


def read_candidates(info_path, shape_path):
    """Name and water area (ha) of every LAGOS lake, to choose the lakes to include."""
    candidates = {}
    with open(info_path, encoding='utf-8', newline='') as f:
        for row in csv.DictReader(f):
            candidates[row['lagoslakeid']] = [lake_name(row['lake_namegnis'], row['lake_namelagos']), None]
    with open(shape_path, encoding='utf-8', newline='') as f:
        for row in csv.DictReader(f):
            if row['lagoslakeid'] in candidates:
                candidates[row['lagoslakeid']][1] = num(row['lake_waterarea_ha'])
    return candidates


def read_fish_ids(fish_dir):
    """LAGOS ids of the lakes in the fish survey tiles (data/fish), or an empty set."""
    index_path = os.path.join(fish_dir, 'index.json')
    if not os.path.exists(index_path):
        log(f'No fish tiles at {fish_dir}; fish survey lakes not added')
        return set()
    with open(index_path, encoding='utf-8') as f:
        keys = json.load(f)['tiles']
    ids = set()
    for key in keys:
        with open(os.path.join(fish_dir, f'{key}.json'), encoding='utf-8') as f:
            ids.update(json.load(f)['lakes'])
    return ids


def select_ids(rule, data_ids, candidates, fish_ids=()):
    """The lakes to include under an --include rule (see the module docstring)."""
    if rule == 'data':
        return set(data_ids)
    if rule == 'all':
        return set(data_ids) | set(candidates)
    surveyed = set(fish_ids) & set(candidates)
    big = {k for k, (_, area) in candidates.items() if area is not None and area >= MIN_AREA_HA}
    if rule == 'all10':
        return set(data_ids) | big | surveyed
    return set(data_ids) | {k for k in big if candidates[k][0]} | surveyed       # named10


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
def build_lakes(src, include='named10', fish_dir=None):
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

    data_ids = set(depth) | with_trophic
    log(f'Lakes with depth or trophic data: {len(data_ids):,}')
    if include == 'data':
        ids = data_ids
    else:
        candidates = read_candidates(paths['info'], paths['shape'])
        fish_ids = read_fish_ids(fish_dir) if fish_dir else set()
        ids = select_ids(include, data_ids, candidates, fish_ids)
        if fish_ids:
            plain = select_ids(include, data_ids, candidates)
            log(f'Fish survey lakes: {len(fish_ids):,}; {len(ids - plain):,} of them added only for their surveys'
                + (f'; {len(fish_ids - set(candidates)):,} not in LOCUS' if fish_ids - set(candidates) else ''))
        log(f'LOCUS: {len(candidates):,} lakes, {sum(1 for n, _ in candidates.values() if n):,} named; '
            f'"{include}" adds {len(ids - data_ids):,} lakes without data  ({time.time() - t0:.0f}s)')
    log(f'Selected lakes ({include}): {len(ids):,}')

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
        rec = {
            'id': int(lake), 'lat': lat, 'lon': lon,
            'name': lake_name(i.get('lake_namegnis'), i.get('lake_namelagos')),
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


def tiles_of(lakes):
    """Tile key -> the lakes in that tile."""
    tiles = collections.defaultdict(list)
    for rec in lakes:
        for key in lake_tiles(rec):
            tiles[key].append(rec)
    return tiles


def has_data(rec):
    return rec['maxDepthM'] is not None or rec['tsi'] is not None


def outline_points(rec):
    return sum(len(ring) for ring in rec['outline']) if rec['outline'] else 0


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

    # The header's lake count and the records' string indexes are u16 (0xFFFF = none)
    if len(members) > NONE16 or len(strings) >= NONE16:
        raise ValueError(f'tile too full for LKT1: {len(members):,} lakes, {len(strings):,} strings')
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

    tile_info = {}
    for key, members in sorted(tiles_of(lakes).items()):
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
WITH_NAMED10 = ('named10', 'all10', 'all')
CHECKS = [
    # name, a point on the lake, the LAGOS id expected there (None = no lake), what to expect
    # (TSI, max depth ft) for eyeballing, and the --include rules that include the lake
    ('Geneva Lake, WI', 42.567, -88.504, 4394, '~38, 135 ft', INCLUDE_RULES),
    ('Delavan Lake, WI', 42.61, -88.60, 5072, '~52, 56 ft', INCLUDE_RULES),
    ('Mille Lacs, MN (west pin)', 46.2221, -93.7019, 2498, '~46, 43 ft', INCLUDE_RULES),
    ('Lake Vermilion, MN', 47.86, -92.30, 2554, '~46, 44-76 ft', INCLUDE_RULES),
    ('Lake Mendota, WI', 43.105, -89.42, 5371, '~56, 83 ft', INCLUDE_RULES),
    # Named lakes of 10+ acres with no depth or water quality data (outline only)
    ('Silver Lake, Walworth Co., WI', 42.7264, -88.5708, 5358, 'no data, 86 acres', WITH_NAMED10),
    ('Elkhorn Lake, Walworth Co., WI', 42.6587, -88.5305, 51628, 'no data, 29 acres', WITH_NAMED10),
    ('Nelson Lake, Crow Wing Co., MN', 46.6142, -93.8446, 44223, 'no data, 307 acres', WITH_NAMED10),
    ('Lemans Lake, Hennepin Co., MN', 45.1721, -93.4062, 85689, 'no data, 60 acres', WITH_NAMED10),
    # Included only for their fish surveys (data/fish): unnamed, and under 10 acres
    ('Unnamed lake, Kenosha Co., WI', 42.5302, -87.9207, 23455, 'fish surveys, unnamed, 121 acres', WITH_NAMED10),
    ('Hart Lake, St. Louis Co., MN', 47.0726, -91.8755, 114105, 'fish surveys, 9.5 acres', WITH_NAMED10),
    # A named lake under 10 acres: only --include all has it
    ('Lake Como, Hennepin Co., MN', 44.90445, -93.54149, 24348, 'no data, 7.7 acres', ('all',)),
]


def report(lakes, tile_info, out_dir, pts_before, pts_after, include):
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
    log(f'  with depth or trophic data: {count(has_data):,}   name and outline only: {count(lambda r: not has_data(r)):,}')
    log(f'Outline points: {pts_before:,} -> {pts_after:,} after {SIMPLIFY_TOLERANCE_M} m simplification')
    largest_key = max(tile_info, key=lambda k: tile_info[k]['bytes'])
    with open(os.path.join(out_dir, f'{largest_key}.bin'), 'rb') as f:
        largest_gz = len(gzip.compress(f.read(), 6))
    log(f'Tiles: {len(tile_info):,}, total {total_bytes / 1024:,.0f} KB; median {sizes[len(sizes) // 2] / 1024:,.1f} KB; '
        f'largest {largest_key} {sizes[-1] / 1024:,.1f} KB ({largest_gz / 1024:,.1f} KB gzipped), '
        f'most lakes in a tile {max(t["lakes"] for t in tile_info.values()):,}')

    log('\nLakes in the most tiles and with the most outline points:')
    for r in sorted(lakes, key=lambda r: -len(lake_tiles(r)))[:5]:
        log(f'  {r["name"] or "Unnamed"} (id {r["id"]}, {r["state"]}): {len(lake_tiles(r))} tiles')
    for r in sorted(lakes, key=lambda r: -outline_points(r))[:5]:
        log(f'  {r["name"] or "Unnamed"} (id {r["id"]}, {r["state"]}): {outline_points(r):,} points in {len(r["outline"] or [])} rings')

    dupes = collections.Counter()
    for key, members in tiles_of(lakes).items():
        names = collections.Counter(r['name'] for r in members if r['name'])
        dupes.update({n: c for n, c in names.items() if c > 1})
    log(f'Names used by more than one lake in the same tile: {len(dupes):,} names, {sum(dupes.values()):,} lakes; '
        f'most: {", ".join(f"{n} ({c})" for n, c in dupes.most_common(5))}')

    log('\nSpot checks (pin -> lake found by outline in the written tile):')
    failed = 0
    for name, lat, lon, expect_id, expect, rules in CHECKS:
        if include not in rules:
            expect_id, expect = None, f'left out by --include {include}'
        path = os.path.join(out_dir, f'{tile_key(lat, lon)}.bin')
        found = []
        if os.path.exists(path):
            with open(path, 'rb') as f:
                found = [l for l in decode_tile(f.read()) if l['rings'] and point_in_rings(lat, lon, l['rings'])]
        l = min(found, key=lambda x: x['areaHa']) if found else None
        ok = (l['id'] if l else None) == expect_id
        failed += not ok
        if not l:
            log(f'  {"ok  " if ok else "FAIL"} {name}: pin is not inside any lake outline   [expected {expect}]')
            continue
        depth = f'{l["maxDepthM"] * 3.281:.0f} ft' if math.isfinite(l['maxDepthM']) else 'no depth'
        tsi = f'{l["tsi"]:.1f}' if math.isfinite(l['tsi']) else 'no TSI'
        log(f'  {"ok  " if ok else "FAIL"} {name}: {l["name"]} (id {l["id"]}) TSI {tsi}, {depth}, '
            f'{l["areaHa"] * 2.471:,.0f} acres, {sum(len(r) for r in l["rings"])} outline points   [expected {expect}]')
    if failed:
        log(f'{failed} spot check(s) FAILED')


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--src', default=os.path.join(root, 'reference_only'), help='folder holding the LAGOS-US downloads')
    parser.add_argument('--out', default=os.path.join(root, 'data', 'lakes'), help='tile output folder')
    parser.add_argument('--debug', default=os.path.join(root, 'build'), help='folder for lakes.json (not shipped)')
    parser.add_argument('--fish', default=os.path.join(root, 'data', 'fish'),
                        help='fish survey tiles whose lakes named10/all10 also include')
    parser.add_argument('--include', choices=INCLUDE_RULES, default='named10',
                        help='which lakes to include (see the top of this file); default named10')
    args = parser.parse_args()

    t0 = time.time()
    lakes, pts_before, pts_after = build_lakes(args.src, args.include, args.fish)
    tile_info = write_outputs(lakes, args.out, args.debug)
    report(lakes, tile_info, args.out, pts_before, pts_after, args.include)
    log(f'\nDone in {time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
