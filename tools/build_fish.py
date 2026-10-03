#!/usr/bin/env python3
"""Build per-lake fish summaries from MidFish (USGS 2026) for the app.

MidFish: Link, Verhoeven, Masui, Nelson, Frater & Hansen (2026), U.S. Geological
Survey data release, doi:10.5066/P1337ZQC, CC0. Standardized state fish surveys for
IA, IL, IN, MI, MN, SD and WI, 1937-2023 (60M fish records, ~8,400 lakes).

Each MidFish lake is matched to a LAGOS-US lake (lagoslakeid):
  1. by the state's lake id through the MGLP crosswalks (MN DOW, WI WBIC, MI NewKey,
     IA lake id, SD state id, IN finfo GUID), else
  2. by its NHD HR permanent id (MidFish nhdhr_id = LOCUS lake_nhdid).
Lakes split into sub-basins in state data (e.g. MN DOW xx-01/xx-02) are merged into
the one LAGOS lake; each sub-basin id is kept in "src".

Per lake and species (all species; names and aliases from tools/fish_species_map.json):
  - presence: fish counted, first/last year caught, number of years caught
  - catch rate: catch per unit effort from valid (cpue_invalid = n) survey efforts,
    zeros included, with the lake's most recent standard gear (ties: the gear that
    catches the species best in that state; species marked preferTargeted use surveys
    aimed at them when the lake has any); the median of the lake's last 3 survey years
    with that gear, and its percentile among the state's lakes that have the species
    (same gear, unit and survey kind).
    An effort counts toward a species only if it counted that species: its target
    list names the species, its group (gamefish, panfish, basses) or all species; with
    no target listed, it must have recorded 4+ species (a community survey). A species
    caught anywhere in a survey (lake, year, gear, target) counts for all its efforts.
    Targeted surveys (e.g. spring muskie netting) are kept apart from general ones.
    Minnesota: only MidFish's standard survey types, except surveys naming the species.
    MidFish's own abundance product supplies the 8 species it rates (its gear, month,
    effort and survey rules); other species use the month windows from its inclusion
    table for that state and gear (surveys naming the species are exempt), and skip
    juvenile/recruitment surveys. A zero catch
    rate is left out when the species was caught in the lake during or after those years.
  - size: lengths from the last 10 years the species was measured in the lake:
    count, median of stock-length fish and up, max; all-time max and year; and
    PSD-style shares of stock-length fish reaching quality, preferred, memorable and
    trophy length (species map). Lengths past the species' plausible max are dropped.
  - forage fish present (cisco, gizzard shad, rainbow smelt, alewife)
Rows MidFish flags as likely duplicates (fish re-listed from age studies) are skipped.

Output
  data/fish/index.json          tiles, species names/groups/app ids, gear labels, credits
  data/fish/<lat>_<lon>.json    lakes whose LAGOS center falls in that 1-degree cell
                                (same grid and key as data/lakes, so the app fetches the
                                file for the matched lake's center)
  build/fish.json               every lake's summary with names (debugging; not shipped)

Usage (from the repository root; needs DuckDB:  pip install duckdb):
  python tools/build_fish.py
  python tools/build_fish.py --src reference_only --out data/fish --debug build

RECORD FORMAT (keys are short to keep the files small)
  lake:    { "src": [[state, stateLakeId, name], ...], "y": [firstYear, lastYear],
             "ny": yearsSurveyed, "last": "YYYY-MM-DD", "sp": { code: species }, "f": [forage codes] }
  species: { "n": fishCounted, "y": [first, last], "ny": yearsCaught,
             "c": { "g": gear, "u": unit, "v": cpue, "y": [first, last], "k": yearsUsed, "p": percentile,
                    "t": 1 when from surveys targeting the species },
             "s": { "n": measured, "y": [first, last], "med": in, "max": in,
                    "mx": [allTimeMaxIn, year], "ns": stockLengthFish, "q": [Q%, P%, M%, T%] } }
  "c" and "s" are left out when there is no usable data.
"""
import argparse
import csv
import json
import math
import os
import re
import sys
import time
from collections import defaultdict
from datetime import date

try:
    import duckdb
except ImportError:
    sys.exit('This build needs DuckDB:  pip install duckdb')

TILE_DEGREES = 1
GEARS = ('gill_net', 'frame_net', 'boat_electrofishing')   # standard survey gears used for catch rates
CPUE_YEARS = 3          # survey years averaged (median) for a lake's catch rate
SIZE_WINDOW_YEARS = 10  # lengths from this many years back from the last measured year
MIN_MEASURED = 5        # fewer measured fish than this: no size summary
MIN_STATE_LAKES = 10    # gear must cover this many lakes in a state to rank lakes on it
COMMUNITY_MIN_SPECIES = 4  # an effort with no target listed counts as "all species" if it recorded this many
DEFAULT_MAX_IN = 60     # longest plausible length when the species map has no psd or maxIn
MAX_OVER_TROPHY = 1.25  # ...otherwise trophy length x this (longer = data error)
TOP_GEARS = 2           # a lake's catch rate uses one of the state's best gears for the species (by lake coverage)
# Minnesota survey types MidFish uses for abundance (c_MN_Filtering_for_CPUE.Rmd), lowercase
MN_SURVEY_TYPES = ('historical', 'large lake survey', 'population assessment', 'standard survey',
                   'initial survey', 're-survey')
ESOCIDS_PERCIDS = {'northern_pike', 'muskellunge', 'tiger_muskie', 'grass_pickerel', 'walleye', 'sauger',
                   'saugeye', 'yellow_perch'}
CENTRARCHIDS = {'largemouth_bass', 'smallmouth_bass', 'spotted_bass', 'bluegill', 'pumpkinseed', 'green_sunfish',
                'redear_sunfish', 'warmouth', 'rock_bass', 'black_crappie', 'white_crappie', 'hybrid_sunfish',
                'hybrid_crappie', 'crappie_unidentified', 'northern_sunfish'}
BULLHEADS = {'black_bullhead', 'yellow_bullhead', 'brown_bullhead', 'bullhead_unidentified'}
GEAR_PREFIXES = {'boat_electrofishing': ('boat_electrofishing',), 'gill_net': ('gill_net',),
                 'frame_net': ('fyke_net', 'trap_net', 'frame_net')}
STATES = {'Minnesota': 'MN', 'Wisconsin': 'WI', 'Michigan': 'MI', 'Iowa': 'IA',
          'Illinois': 'IL', 'Indiana': 'IN', 'South_Dakota': 'SD'}
CROSSWALKS = {   # state -> (file, state id column)
    'MN': ('minnesota_crosswalk.csv', 'DOWLKNUM'),
    'WI': ('wisconsin_crosswalk.csv', 'WBIC'),
    'MI': ('michigan_crosswalk.csv', 'NewKey'),
    'IA': ('iowa_crosswalk.csv', 'LAKE_ID'),
    'SD': ('south_dakota_crosswalk.csv', 'StateID'),
    'IN': ('indiana_crosswalk.csv', 'finfo_id'),
}
# Effort units -> (label, multiplier to that label)
UNITS = {
    'net_night': ('net night', 1), 'net_nights': ('net night', 1),
    'hours': ('hour', 1), 'minutes': ('hour', 1 / 60), 'seconds': ('hour', 1 / 3600),
    'lifts': ('net lift', 1), 'sets': ('net set', 1), 'number_of_nets': ('net', 1),
}


def log(msg, t0=[time.time()]):
    print(f'[{time.time() - t0[0]:6.1f}s] {msg}', flush=True)


def tile_key(lat, lon):
    return f'{math.floor(lat / TILE_DEGREES) * TILE_DEGREES}_{math.floor(lon / TILE_DEGREES) * TILE_DEGREES}'


def norm_id(state, value):
    """State lake ids as both MidFish and the crosswalks write them (MN drops a leading zero)."""
    v = (value or '').strip()
    if not v or v.upper() == 'NA':
        return None
    if state in ('MN', 'WI', 'IL') and re.fullmatch(r'\d+(\.0+)?', v):
        return str(int(float(v)))
    return v.upper()


def pretty(code):
    name = code.replace('_x_', ' × ').replace('_', ' ').strip()
    return name[:1].upper() + name[1:]


def gear_label(method):
    label = method.replace('boat_electrofishing', 'electrofishing').replace('_', ' ')
    return re.sub(r'\b(ac|dc)\b', lambda m: m.group(1).upper(), label)


# --- Species ---
def species_table(con, smap):
    """MidFish name -> code, for every name in the data (None = excluded)."""
    alias = {}
    for code, info in smap['species'].items():
        alias[code] = code
        for a in info.get('aliases', []):
            alias[a] = code
    names = [r[0] or '' for r in con.execute('SELECT DISTINCT species_1 FROM f').fetchall()]
    table, others = {}, set()
    for raw in names:
        if raw in alias:
            table[raw] = alias[raw]
        elif raw in smap['exclude'] or any(p in raw for p in smap['excludePatterns']):
            table[raw] = None
        else:
            table[raw] = raw
            others.add(raw)
    return table, others


# --- Lakes ---
def lake_table(con, src):
    """(state code, normalized state lake id) -> set of lagoslakeids."""
    cw_dir = os.path.join(src, 'mglp_crosswalks_csv')
    crosswalk = defaultdict(set)
    for st, (fname, col) in CROSSWALKS.items():
        with open(os.path.join(cw_dir, fname), newline='', encoding='utf-8-sig') as fh:
            for row in csv.DictReader(fh):
                lid, sid = (row.get('lagoslakeid') or '').strip(), norm_id(st, row.get(col))
                if lid and sid and lid.upper() != 'NA':
                    crosswalk[(st, sid)].add(int(float(lid)))

    info_path = os.path.join(src, 'edi.854.1 LAGOS-US LOCUS', 'lake_information.csv').replace('\\', '/')
    lagos = {}   # lagoslakeid -> (lat, lon, name)
    by_nhd = defaultdict(set)
    for lid, nhd, lat, lon, name in con.execute(f"""
            SELECT lagoslakeid, CAST(lake_nhdid AS VARCHAR), lake_lat_decdeg, lake_lon_decdeg,
                   coalesce(lake_namelagos, lake_namegnis)
            FROM read_csv('{info_path}', all_varchar = true, header = true, quote = '"', escape = '"')""").fetchall():
        lid = int(lid)
        lagos[lid] = (float(lat), float(lon), None if name in (None, 'NA') else name)
        if nhd and nhd != 'NA':
            by_nhd[nhd.split('.')[0]].add(lid)

    lakes = con.execute("""SELECT DISTINCT state, lake_id, nhdhr_id, lake_name FROM f""").fetchall()
    mapping, how = {}, defaultdict(int)
    names = {}
    for state, lake_id, nhdhr, lake_name in lakes:
        st = STATES[state]
        sid = norm_id(st, lake_id)
        if sid is None:
            continue
        names.setdefault((st, sid), lake_name)
        ids = crosswalk.get((st, sid))
        if ids:
            how['state id'] += 1
        else:
            nhd = (nhdhr or '').replace('nhdhr_', '').split('.')[0]
            ids = by_nhd.get(nhd)
            how['NHD id' if ids else 'no match'] += 1
        if ids:
            mapping.setdefault((st, sid), set()).update(ids)
    return mapping, names, lagos, dict(how)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--src', default='reference_only')
    ap.add_argument('--out', default='data/fish')
    ap.add_argument('--debug', default='build', help='folder for build/fish.json ("" to skip)')
    ap.add_argument('--map', default='tools/fish_species_map.json')
    args = ap.parse_args()

    smap = json.load(open(args.map, encoding='utf-8'))
    hive = os.path.join(args.src, 'midfish', 'Midwest_Hive_Data_Files', '*', '*.parquet').replace('\\', '/')
    con = duckdb.connect()
    con.execute(f"CREATE VIEW f AS SELECT * FROM read_parquet('{hive}', hive_partitioning = true, union_by_name = true)")

    log('Species names')
    sp_table, others = species_table(con, smap)
    con.execute('CREATE TABLE spmap (raw VARCHAR, code VARCHAR)')
    con.executemany('INSERT INTO spmap VALUES (?, ?)', [(r, c) for r, c in sp_table.items() if c])

    log('Matching lakes to LAGOS-US')
    mapping, src_names, lagos, how = lake_table(con, args.src)
    log(f'  MidFish lakes matched: {how}')
    rev_state = {v: k for k, v in STATES.items()}
    con.execute('CREATE TABLE lakemap (state VARCHAR, lake_id VARCHAR, lagos INTEGER)')
    rows = []
    # Join on the raw MidFish lake_id, so map every raw id that normalizes to a matched key
    for state, lake_id in con.execute('SELECT DISTINCT state, lake_id FROM f').fetchall():
        key = (STATES[state], norm_id(STATES[state], lake_id))
        for lid in mapping.get(key, ()):
            rows.append((state, lake_id, lid))
    con.executemany('INSERT INTO lakemap VALUES (?, ?, ?)', rows)

    # Length categories and the longest plausible length per species (longer = data error)
    con.execute('CREATE TABLE psd (code VARCHAR, s DOUBLE, q DOUBLE, p DOUBLE, m DOUBLE, t DOUBLE, maxin DOUBLE)')
    con.executemany('INSERT INTO psd VALUES (?, ?, ?, ?, ?, ?, ?)', [
        (c, *(i.get('psd') or [None] * 5), i.get('maxIn') or (i['psd'][4] * MAX_OVER_TROPHY if i.get('psd') else None))
        for c, i in smap['species'].items()])
    # Species dropped for a state because its records there are miscoded
    con.execute('CREATE TABLE stexcl (state VARCHAR, code VARCHAR)')
    con.executemany('INSERT INTO stexcl VALUES (?, ?)', [
        (state, code) for code, states in smap.get('stateExclude', {}).items() for state in states])

    # One normalized fish view: species code, LAGOS lake, effort key, length in inches
    con.execute("""
        CREATE VIEW fx AS
        SELECT m.lagos, CASE WHEN x.code IS NULL THEN s.code END AS code, f.state, CAST(f.year AS INTEGER) AS year,
               coalesce(f.date_total_effort_ident, f.date_sample, f.date_survey) AS d,
               f.state || '|' || f.total_effort_ident AS eff,
               f.sampling_method_simple AS gs, f.sampling_method AS gm, lower(coalesce(f.target_species, '')) AS tgt,
               CAST(f.month AS INTEGER) AS mon, lower(coalesce(f.survey_type, '')) AS stype,
               f.total_effort_1 AS e1, f.total_effort_1_units AS u, f.cpue_invalid AS invalid,
               CASE f.length_unit_1 WHEN 'millimeters' THEN f.length_1 / 25.4
                                    WHEN 'inches' THEN f.length_1 END AS len
        FROM f JOIN lakemap m ON m.state = f.state AND m.lake_id = f.lake_id
               LEFT JOIN spmap s ON s.raw = coalesce(f.species_1, '')
               LEFT JOIN stexcl x ON x.state = f.state AND x.code = s.code
        -- fish re-listed from age studies are flagged as duplicates by MidFish
        WHERE coalesce(f.flag, '') NOT ILIKE '%duplicate%'""")

    log('Lake survey summary')
    lakes = {}
    for lid, y0, y1, ny, last in con.execute("""
            SELECT lagos, min(year), max(year), count(DISTINCT year), max(d) FROM fx GROUP BY lagos""").fetchall():
        lakes[lid] = {'src': [], 'y': [y0, y1], 'ny': ny, 'last': str(last) if last else None, 'sp': {}}
    for (st, sid), ids in mapping.items():
        for lid in ids:
            if lid in lakes:
                lakes[lid]['src'].append([st, sid, src_names.get((st, sid))])

    log('Presence')
    for lid, code, n, y0, y1, ny in con.execute("""
            SELECT lagos, code, count(*), min(year), max(year), count(DISTINCT year)
            FROM fx WHERE code IS NOT NULL GROUP BY lagos, code""").fetchall():
        lakes[lid]['sp'][code] = {'n': n, 'y': [y0, y1], 'ny': ny}

    log('Catch rates')
    cpue_codes = {c for c, i in smap['species'].items() if i.get('group') in ('game', 'pan', 'rough') or i.get('forage')}
    con.execute('CREATE TABLE cpue_codes (code VARCHAR)')
    con.executemany('INSERT INTO cpue_codes VALUES (?)', [(c,) for c in cpue_codes])
    unit_case = ' '.join(f"WHEN '{u}' THEN {mult}" for u, (_, mult) in UNITS.items())
    label_case = ' '.join(f"WHEN '{u}' THEN '{label}'" for u, (label, _) in UNITS.items())
    gears = ', '.join(f"'{g}'" for g in GEARS)
    units = ', '.join(f"'{u}'" for u in UNITS)
    pooled = defaultdict(lambda: [0.0, 0.0])   # (state, lagos, code, gear|unit|kind, year) -> [fish, effort]

    # 1. The species MidFish rates itself (abundance_product.csv): its own gear, season and
    #    effort rules for adult abundance, zeros included
    ab_path = os.path.join(args.src, 'midfish', 'Abundance_Data_Files', 'abundance_product.csv').replace('\\', '/')
    expert = set()
    for st, lid, raw, method, unit, year, fish, effort in con.execute(f"""
            SELECT a.state, m.lagos, a.species_1, a.sampling_method, a.total_effort_1_units, CAST(a.year AS INTEGER),
                   sum(CAST(a.count AS DOUBLE)), sum(CAST(a.total_effort_1 AS DOUBLE))
            FROM read_csv('{ab_path}', header = true, all_varchar = true, quote = '"', escape = '"') a
            JOIN lakemap m ON m.state = a.state AND m.lake_id = a.lake_id
            WHERE CAST(a.total_effort_1 AS DOUBLE) > 0 AND a.total_effort_1_units IN ({units})
            GROUP BY ALL""").fetchall():
        code = sp_table.get(raw)
        if not code:
            continue
        expert.add(code)
        label, mult = UNITS[unit]
        cell = pooled[(st, lid, code, f'{method}|{label}|standard', year)]
        cell[0] += fish
        cell[1] += effort * mult

    # 2. Every other species, from the fish records. Seasons: the months MidFish accepts
    #    for that state and gear type (any species); juvenile/recruitment surveys left out
    seasons = defaultdict(set)
    with open(os.path.join(args.src, 'midfish', 'Abundance_Data_Files', 'cpue_inclusion_table.csv'),
              newline='', encoding='utf-8') as fh:
        for row in csv.DictReader(fh):
            method = row['sampling_method']
            simple = next((g for g, prefixes in GEAR_PREFIXES.items() if method.startswith(prefixes)), None)
            lo, hi = row['month_min'], row['month_max']
            if simple:
                seasons[(row['state'].replace(' ', '_'), simple)] |= (
                    set(range(1, 13)) if lo == 'NA' or hi == 'NA' else set(range(int(lo), int(hi) + 1)))
    # As SQL: listed state/gear pairs must fall in their months; unlisted pairs pass
    listed = ' OR '.join(f"(state = '{s}' AND gs = '{g}')" for (s, g) in seasons)
    allowed = ' OR '.join(f"(state = '{s}' AND gs = '{g}' AND mon IN ({', '.join(map(str, sorted(ms)))}))"
                          for (s, g), ms in seasons.items())
    season_sql = f'(NOT ({listed}) OR {allowed})' if seasons else 'TRUE'
    efforts = con.execute(f"""
        SELECT lagos, state, eff, any_value(year), gm || '|' || (CASE u {label_case} END),
               max(e1) * any_value(CASE u {unit_case} END), any_value(tgt), count(DISTINCT code),
               bool_or(state <> 'Minnesota' OR stype IN ({', '.join(f"'{t}'" for t in MN_SURVEY_TYPES)})),
               bool_or({season_sql})
        FROM fx
        WHERE invalid = 'n' AND gs IN ({gears}) AND e1 > 0 AND u IN ({units})
          AND NOT regexp_matches(stype, 'juvenile|recruitment')
        GROUP BY lagos, state, eff, gm, u""").fetchall()
    catches = defaultdict(dict)   # (eff, lagos) -> {code: fish}
    for eff, lid, code, c in con.execute("""
            SELECT eff, lagos, code, count(*) FROM fx
            WHERE invalid = 'n' AND code IN (SELECT code FROM cpue_codes) GROUP BY eff, lagos, code""").fetchall():
        catches[(eff, lid)][code] = c

    # Which species a survey effort counted, from its target species: a survey aimed at
    # walleye doesn't record bluegill, so its "no bluegill" isn't a zero catch. With no
    # target listed, an effort that recorded several species counted everything.
    groups_of = defaultdict(set)
    for code, info in smap['species'].items():
        groups_of[info.get('group')].add(code)
    target_sets = {
        'all_species': None, 'all species': None,
        'gamefish_species': groups_of['game'], 'panfish': groups_of['pan'],
        'panfish_gamefish': groups_of['game'] | groups_of['pan'],
        'basses': {'largemouth_bass', 'smallmouth_bass', 'spotted_bass'},
        'bluegilly': {'bluegill'}, 'bluegilln': {'bluegill'},
        # family words used in Wisconsin targets (as in MidFish's own filtering scripts)
        'escocid_percid': ESOCIDS_PERCIDS, 'centrarchid_panfish': CENTRARCHIDS, 'centrarchids': CENTRARCHIDS,
        'non_gamefish_species': groups_of['rough'] | groups_of['other'] | BULLHEADS,
    }
    related = {'muskellunge': {'tiger_muskie'}, 'walleye': {'saugeye'}, 'sauger': {'saugeye'}}
    target_cache = {}

    def counted(tgt, nspecies):
        """(species counted or None for all, species explicitly targeted) for an effort's target text."""
        key = (tgt, nspecies >= COMMUNITY_MIN_SPECIES)
        if key not in target_cache:
            if not tgt:
                target_cache[key] = (None, set()) if nspecies >= COMMUNITY_MIN_SPECIES else (set(), set())
            else:
                codes, explicit, everything = set(), set(), False
                for token in re.split(r'[,;]', tgt):
                    token = token.strip()
                    if token in target_sets:
                        if target_sets[token] is None:
                            everything = True
                        else:
                            codes |= target_sets[token]
                    elif sp_table.get(token):
                        code = sp_table[token]
                        explicit |= {code} | related.get(code, set())
                codes |= explicit
                target_cache[key] = (None if everything else codes, explicit)
        return target_cache[key]

    present = defaultdict(set)    # lagos -> species codes caught there (rated from the fish records)
    for lid, lake in lakes.items():
        present[lid] = {c for c in lake['sp'] if c in cpue_codes and c not in expert}
    # A species caught anywhere in a survey (same lake, year, gear and target) was being
    # recorded by it, so all of that survey's efforts count for it, zeros included
    survey_caught = defaultdict(set)
    for lid, st, eff, year, gear, effort, tgt, nspecies, standard, in_season in efforts:
        survey_caught[(lid, year, gear, tgt)].update(catches.get((eff, lid), {}))
    for lid, st, eff, year, gear, effort, tgt, nspecies, standard, in_season in efforts:
        allowed, explicit = counted(tgt, nspecies)
        # Minnesota non-standard surveys, and general surveys outside the accepted months,
        # count only for the species they name (spring muskie netting is in April-May)
        if not standard or not in_season:
            if not explicit:
                continue
            allowed = explicit
        caught = catches.get((eff, lid), {})
        recorded = survey_caught[(lid, year, gear, tgt)]
        for code in present[lid]:
            if allowed is not None and code not in allowed and code not in recorded:
                continue
            # Targeted surveys (e.g. spring muskie netting) catch far more of their target,
            # so they're compared only with other targeted surveys
            g = gear + ('|targeted' if code in explicit else '|general')
            cell = pooled[(st, lid, code, g, year)]
            cell[0] += caught.get(code, 0)
            cell[1] += effort

    per_lake = defaultdict(list)        # (state, lagos, code, gear) -> [(year, cpue)]
    coverage = defaultdict(set)         # (state, code, gear) -> lakes where that gear caught the species
    for (st, lid, code, gear, year), (fish, effort) in pooled.items():
        per_lake[(st, lid, code, gear)].append((year, fish / effort))
        if fish > 0:
            coverage[(st, code, gear)].add(lid)
    # Gear ranking per state and species: the gears that caught it in the most lakes
    rank = defaultdict(list)
    for (st, code, gear), lakes_with in coverage.items():
        if len(lakes_with) >= MIN_STATE_LAKES:
            rank[(st, code)].append((len(lakes_with), gear))
    rank = {k: [g for _, g in sorted(v, reverse=True)] for k, v in rank.items()}
    chosen = {}   # (lagos, code) -> (state, gear, value, years)
    lake_gears = defaultdict(set)
    for (st, lid, code, gear) in per_lake:
        lake_gears[(st, lid, code)].add(gear)
    prefer_targeted = {c for c, i in smap['species'].items() if i.get('preferTargeted')}
    for (st, lid, code), have in lake_gears.items():
        ranked = rank.get((st, code), [])
        options = [g for g in ranked if g in have]
        if code in prefer_targeted and any(g.endswith('|targeted') for g in options):
            options = [g for g in options if g.endswith('|targeted')]
        top = [g for g in options if ranked.index(g) < TOP_GEARS]
        options = top or options
        if not options or (lid, code) in chosen:   # a lake in two states keeps the first
            continue
        # Of the state's best gears for the species, the lake's most recent data wins
        gear = max(options, key=lambda g: (max(y for y, _ in per_lake[(st, lid, code, g)]), -ranked.index(g)))
        ys = sorted(per_lake[(st, lid, code, gear)])[-CPUE_YEARS:]
        vals = sorted(v for _, v in ys)
        mid = len(vals) // 2
        value = vals[mid] if len(vals) % 2 else (vals[mid - 1] + vals[mid]) / 2
        chosen[(lid, code)] = (st, gear, value, [ys[0][0], ys[-1][0]], len(ys))
    # Percentile within state, species and gear (lakes where the species was caught)
    groups = defaultdict(list)
    for (lid, code), (st, gear, value, _, _) in chosen.items():
        groups[(st, code, gear)].append(value)
    for vals in groups.values():
        vals.sort()
    gear_labels = {}
    for (lid, code), (st, gear, value, years, k) in chosen.items():
        vals = groups[(st, code, gear)]
        below = sum(1 for v in vals if v < value)
        equal = sum(1 for v in vals if v == value)
        pct = round(100 * (below + 0.5 * equal) / len(vals)) if len(vals) >= MIN_STATE_LAKES else None
        method, unit, kind = gear.split('|')
        gear_labels[method] = gear_label(method)
        rec = {'g': method, 'u': unit, 'v': round(value, 3 if value < 1 else 2), 'y': years, 'k': k}
        if kind == 'targeted':
            rec['t'] = 1
        if pct is not None and value > 0:   # none caught lately: the rank means nothing
            rec['p'] = pct
        sp = lakes[lid]['sp'].get(code)
        if not sp:   # MidFish rows can rate a species never caught in the lake
            continue
        if value == 0 and sp['y'][1] >= years[0]:
            continue   # caught in the lake then or since, just not by this gear: a zero would mislead
        sp['c'] = rec

    log('Sizes')
    size_rows = con.execute(f"""
        WITH m AS (
            SELECT fx.lagos, fx.code, fx.year, fx.len FROM fx
            LEFT JOIN psd ON psd.code = fx.code
            WHERE fx.code IS NOT NULL AND fx.len >= 1 AND fx.len <= coalesce(psd.maxin, {DEFAULT_MAX_IN})),
        last AS (SELECT lagos, code, max(year) AS ly FROM m GROUP BY lagos, code),
        allmax AS (SELECT lagos, code, arg_max(year, len) AS my, max(len) AS ml FROM m GROUP BY lagos, code)
        SELECT m.lagos, m.code, count(*) AS n, min(m.year), max(m.year),
               -- median of stock-length fish and up, so young-of-year don't drag it down
               quantile_cont(m.len, 0.5) FILTER (WHERE p.s IS NULL OR m.len >= p.s), max(m.len), a.ml, a.my,
               sum(CASE WHEN m.len >= p.s THEN 1 ELSE 0 END),
               sum(CASE WHEN m.len >= p.q THEN 1 ELSE 0 END),
               sum(CASE WHEN m.len >= p.p THEN 1 ELSE 0 END),
               sum(CASE WHEN m.len >= p.m THEN 1 ELSE 0 END),
               sum(CASE WHEN m.len >= p.t THEN 1 ELSE 0 END)
        FROM m JOIN last l ON l.lagos = m.lagos AND l.code = m.code AND m.year > l.ly - {SIZE_WINDOW_YEARS}
               JOIN allmax a ON a.lagos = m.lagos AND a.code = m.code
               LEFT JOIN psd p ON p.code = m.code
        GROUP BY m.lagos, m.code, a.ml, a.my""").fetchall()
    for lid, code, n, y0, y1, med, mx, allmax, allyear, ns, nq, np_, nm, nt in size_rows:
        if n < MIN_MEASURED or code not in lakes[lid]['sp']:
            continue
        rec = {'n': n, 'y': [y0, y1], 'max': round(mx, 1), 'mx': [round(allmax, 1), allyear]}
        if med is not None:
            rec['med'] = round(med, 1)
        if ns:   # PSD-style: share of stock-length fish reaching each larger category
            rec['ns'] = int(ns)
            rec['q'] = [round(100 * x / ns) for x in (nq, np_, nm, nt)]
        lakes[lid]['sp'][code]['s'] = rec

    # Forage list, and drop lakes that matched but have no species after exclusions
    forage = {c for c, i in smap['species'].items() if i.get('forage')}
    for lid, lake in list(lakes.items()):
        if not lake['sp']:
            del lakes[lid]
            continue
        lake['f'] = sorted(c for c in lake['sp'] if c in forage)
        lake['src'].sort()

    log('Writing tiles')
    os.makedirs(args.out, exist_ok=True)
    for name in os.listdir(args.out):
        if name.endswith('.json'):
            os.remove(os.path.join(args.out, name))
    tiles = defaultdict(dict)
    missing_center = 0
    for lid, lake in lakes.items():
        if lid not in lagos:
            missing_center += 1
            continue
        lat, lon, _ = lagos[lid]
        tiles[tile_key(lat, lon)][str(lid)] = lake
    total_bytes = 0
    for key, tile in tiles.items():
        text = json.dumps({'v': 1, 'lakes': tile}, separators=(',', ':'), ensure_ascii=False)
        with open(os.path.join(args.out, f'{key}.json'), 'w', encoding='utf-8') as fh:
            fh.write(text)
        total_bytes += len(text.encode('utf-8'))

    used = set()
    for lake in lakes.values():
        used.update(lake['sp'])
    species_out = {}
    for code in sorted(used):
        info = smap['species'].get(code, {})
        entry = {'name': info.get('name') or pretty(code), 'group': info.get('group', 'other')}
        if info.get('app'):
            entry['app'] = info['app']
        if info.get('psd'):
            entry['psd'] = info['psd']
        if info.get('forage'):
            entry['forage'] = True
        species_out[code] = entry
    index = {
        'format': 'FISH1', 'version': 1, 'built': date.today().isoformat(), 'tileDegrees': TILE_DEGREES,
        'tiles': sorted(tiles), 'lakeCount': len(lakes), 'species': species_out, 'gears': dict(sorted(gear_labels.items())),
        'settings': {'cpueYears': CPUE_YEARS, 'sizeWindowYears': SIZE_WINDOW_YEARS, 'minMeasured': MIN_MEASURED},
        'credits': 'Fish survey data: MidFish (Link, Verhoeven, Masui, Nelson, Frater & Hansen 2026, U.S. Geological Survey '
                   'data release, doi:10.5066/P1337ZQC, CC0), compiled from Iowa, Illinois, Indiana, Michigan, Minnesota, '
                   'South Dakota and Wisconsin natural-resource agency surveys. Summarized for this app.',
        'notes': 'Keys: see tools/build_fish.py RECORD FORMAT. c.p = percentile among lakes in the same state with the '
                 'species, same gear. s.q = % of stock-length fish reaching quality, preferred, memorable, trophy length.',
    }
    with open(os.path.join(args.out, 'index.json'), 'w', encoding='utf-8') as fh:
        json.dump(index, fh, indent=1, ensure_ascii=False)

    if args.debug:
        os.makedirs(args.debug, exist_ok=True)
        dbg = {str(lid): {'name': lagos.get(lid, (0, 0, None))[2], **lake} for lid, lake in lakes.items()}
        with open(os.path.join(args.debug, 'fish.json'), 'w', encoding='utf-8') as fh:
            json.dump(dbg, fh, ensure_ascii=False)

    by_state = defaultdict(int)
    for lake in lakes.values():
        for st in {s[0] for s in lake['src']}:
            by_state[st] += 1
    log(f'Done: {len(lakes)} lakes in {len(tiles)} tiles, {total_bytes / 1e6:.1f} MB '
        f'({missing_center} without a LAGOS center skipped); species codes used: {len(used)} '
        f'({len(others & used)} not in the species map); lakes by state: {dict(sorted(by_state.items()))}')


if __name__ == '__main__':
    main()
