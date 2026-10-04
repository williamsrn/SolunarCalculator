#!/usr/bin/env python3
"""Export the app's data as flat tables (CSV) you can open in Excel or Google Sheets.

The app reads data/species.json and data/fish/*.json, which are built for code, not for
reading. This writes the same data as spreadsheets, one row per thing:

  docs/tables/species_settings.csv   one row per species: every rating setting
  docs/tables/species_phases.csv     one row per species and seasonal phase
  docs/tables/species_tips.csv       one row per tip (conditions and forage tips)
  build/tables/lake_fish.csv         one row per lake and species (fish survey summary;
                                     large, so it goes to build/, which git ignores)

Run from the repository root after changing species.json or rebuilding the fish data:
  python tools/export_tables.py
Files are UTF-8 with a byte-order mark so Excel shows °, – and × correctly.
Standard library only. Column meanings: docs/HOW_THE_RATING_WORKS.md and data/README.md.
"""
import csv
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import species_json  # noqa: E402  (same folder)

OUT = 'docs/tables'
BIG_OUT = 'build/tables'


def write(path, header, rows):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', newline='', encoding='utf-8-sig') as fh:
        w = csv.writer(fh)
        w.writerow(header)
        w.writerows(rows)
    print(f'{path}: {len(rows):,} rows')


def resolved(profile, defaults):
    """A profile with every setting filled from the defaults (as the app does)."""
    out = dict(profile)
    for section in ('lunar', 'pressure', 'wind', 'light', 'waterTempF', 'oxygen', 'turnover'):
        out[section] = {**defaults.get(section, {}), **profile.get(section, {})}
    out['phases'] = profile.get('phases') or defaults.get('phases', [])
    return out


def species_tables(data):
    defaults = data['defaults']
    settings, phases, tips = [], [], []
    for raw in data['species']:
        s = resolved(raw, defaults)
        moon = s.get('spawnMoonBonus')
        settings.append([
            s['id'], s['name'], s.get('group', ''), s.get('bladder', ''), 'yes' if s.get('deepWater') else '',
            s['lunar']['sensitivity'], s['lunar']['newMoonWeight'], s['lunar']['fullMoonWeight'],
            s['lunar']['majorWeight'], s['lunar']['minorWeight'], s['lunar']['fullMoonNightFeeding'],
            s['pressure']['sensitivity'],
            s['wind']['idealMinMph'], s['wind']['idealMaxMph'], s['wind']['maxMph'],
            s['light']['lowLightPreference'], s['light'].get('night', 1.0),
            s['waterTempF']['optimalMin'], s['waterTempF']['optimalMax'], s['waterTempF'].get('lethalMax'),
            s['oxygen']['minMgL'], s['turnover']['effect'],
            s.get('releaseWarningF', ''),
            f"{moon['phase']}: ×{moon['bonus']} from {moon['daysBefore']} days before to {moon['daysAfter']} after the full moon" if moon else '',
            len(s['phases']), s.get('notes', ''),
        ])
        default_night = s['light'].get('night', 1.0)
        for i, ph in enumerate(s['phases'], 1):
            band = ph.get('thermocline') or {}
            phases.append([
                s['id'], s['name'], i, ph['name'],
                'yes' if ph.get('turnover') else '', ph.get('tempMinF', ''), ph.get('tempMaxF', ''), ph.get('direction', ''),
                ph['activity'], ph.get('night', default_night), 'phase' if 'night' in ph else 'species default',
                ph.get('depthFt', ''),
                f"{band.get('aboveFt', 0)} ft above to {band.get('belowFt', 0)} ft below" if band else '',
                ph.get('where', ''), ph.get('when', ''), ph.get('mood', ''),
                ph.get('bigFish', ''), 'yes' if ph.get('closedSeason') else '', ph.get('notes', ''),
            ])
            for key, text in (ph.get('forage') or {}).items():
                tips.append([s['id'], s['name'], 'forage', key, ph['name'], text])
        for key, text in (s.get('conditions') or {}).items():
            tips.append([s['id'], s['name'], 'condition', key, '', text])
        for key, text in (s.get('forage') or {}).items():
            tips.append([s['id'], s['name'], 'forage', key, '(any season)', text])

    write(f'{OUT}/species_settings.csv', [
        'id', 'name', 'group', 'swim bladder', 'deep water',
        'moon sensitivity (0-1)', 'new moon weight', 'full moon weight', 'major period weight', 'minor period weight',
        'full-moon night feeding', 'pressure sensitivity (0-1)',
        'ideal wind min mph', 'ideal wind max mph', 'max wind mph',
        'low-light preference (-1 to 1)', 'night value (default)',
        'optimal water min °F', 'optimal water max °F', 'lethal water °F',
        'oxygen min mg/L', 'turnover effect', 'release warning °F', 'spawning moon bonus', 'phases', 'notes',
    ], settings)
    write(f'{OUT}/species_phases.csv', [
        'species id', 'species', 'order', 'phase', 'turnover phase', 'water min °F', 'water max °F', 'season',
        'activity (rating multiplier)', 'night value', 'night value from', 'depth ft', 'depth vs thermocline',
        'where', 'when', 'mood', 'big fish', 'check regulations', 'notes',
    ], phases)
    write(f'{OUT}/species_tips.csv', ['species id', 'species', 'kind', 'key', 'phase', 'tip'], tips)


def fish_table():
    index_path = 'data/fish/index.json'
    if not os.path.exists(index_path):
        print('data/fish not built; skipping lake_fish.csv')
        return
    index = json.load(open(index_path, encoding='utf-8'))
    names = index['species']
    lagos_names = {}
    if os.path.exists('build/fish.json'):   # lake names from the last fish build (debug copy)
        lagos_names = {k: v.get('name') for k, v in json.load(open('build/fish.json', encoding='utf-8')).items()}

    def band(p):
        if p is None:
            return ''
        return 'High' if p >= 75 else 'Low' if p <= 25 else 'Typical'

    rows = []
    for path in sorted(glob.glob('data/fish/*.json')):
        if path.endswith('index.json'):
            continue
        tile = json.load(open(path, encoding='utf-8'))
        for lid, lake in tile['lakes'].items():
            state, state_id, src_name = lake['src'][0]
            name = lagos_names.get(lid) or src_name or ''
            for code, sp in lake['sp'].items():
                info = names.get(code, {})
                c, s = sp.get('c') or {}, sp.get('s') or {}
                q = s.get('q') or ['', '', '', '']
                psd = info.get('psd') or ['', '', '', '', '']
                rows.append([
                    lid, name, state, state_id, f"{lake['y'][0]}-{lake['y'][1]}", lake['ny'],
                    info.get('name', code), info.get('group', 'other'), info.get('app', ''),
                    sp['n'], sp['y'][0], sp['y'][1], sp['ny'],
                    c.get('v', ''), c.get('u', ''), index['gears'].get(c.get('g'), c.get('g', '')) if c else '',
                    'yes' if c.get('t') else '', f"{c['y'][0]}-{c['y'][1]}" if c else '', c.get('p', ''), band(c.get('p')),
                    s.get('n', ''), f"{s['y'][0]}-{s['y'][1]}" if s else '', s.get('med', ''), s.get('max', ''),
                    (s.get('mx') or ['', ''])[0], (s.get('mx') or ['', ''])[1],
                    psd[0], q[0], psd[1], q[1], psd[2], q[2], psd[3], q[3], psd[4],
                ])
    rows.sort(key=lambda r: (r[2], r[1], r[6]))
    write(f'{BIG_OUT}/lake_fish.csv', [
        'LAGOS lake id', 'lake', 'state', 'state lake id', 'survey years', 'years surveyed',
        'species', 'group', 'app species id',
        'fish counted', 'first year caught', 'last year caught', 'years caught',
        'catch rate', 'per', 'gear', 'targeted survey', 'catch rate years', 'state percentile', 'abundance',
        'fish measured', 'measured years', 'typical length in', 'biggest in (recent)', 'biggest in (all surveys)', 'biggest year',
        'stock length in', '% over quality', 'quality in', '% over preferred', 'preferred in', '% over memorable',
        'memorable in', '% over trophy', 'trophy in',
    ], rows)


if __name__ == '__main__':
    species_tables(species_json.load())
    fish_table()
