# Solunar Tactical

A static web application (HTML, CSS, and plain JavaScript — no build step, no runtime dependencies) for fishing trip planning. It combines astronomical solunar and twilight timing, hourly weather forecasts and archives, limnological lake data, historical agency fish surveys, and 30 species profiles into a calibrated 1–10 day rating, hourly bite chart, and multi-day Trip Planner.

**Live app:** https://microtecllc.com/SolunarCalculator/index.html

---

## Quick Start

Serve the repository root over HTTP (opening `index.html` directly from `file://` blocks `fetch()` for `data/species.json`, binary lake tiles, fish survey tiles, and OpenStreetMap tiles):

```bash
python -m http.server 8765
```

Then open [http://localhost:8765](http://localhost:8765).

---

## Tests

The test suite uses Node's built-in test runner (Node 18+) with **no `npm install` required**:

```bash
npm test
# or: node --test "tests/*.test.mjs"
```

- **79 tests across 11 files** (`tests/*.test.mjs`).
- `tests/load.mjs` executes the browser scripts inside an isolated Node `vm` context with an in-memory `localStorage` stub and a relative-path `fetch` shim that reads real JSON and binary tile files from the repository.
- Suites cover solunar/hourly scoring invariants (including DST 25-hour days and period/hour parity), stratification and turnover models, trophic state (TSI) and dissolved oxygen estimates, species phase matching, binary lake-tile decoding and point-in-polygon lookup, MidFish survey summaries, water-temperature estimation, weather range fetching, Trip Planner date/override logic, saved spot logs, and reference data integrity.

---

## Architecture & Layout

Domain logic lives in pure-function browser modules cleanly separated from DOM wiring, backed by prebuilt 1° spatial tiles so the client downloads only the tile under the selected pin:

| Path | Role |
|---|---|
| `index.html`, `about.html`, `references.html`, `style.css` | Main app (setup bar, rating hero, 6 tabs, location picker `<dialog>`), About page, and searchable References page. |
| `js/scoring.js`, `js/solunar.js`, `js/turnover.js`, `js/lake.js`, `js/species.js`, `js/watertemp.js`, `js/timezone.js` | Pure domain models: day/hourly rating engine, sun/moon/twilight calculations, lake stratification/turnover/thermocline model, Carlson TSI & dissolved oxygen, seasonal phase selection, and water-temperature estimation. |
| `js/lakedb.js`, `js/fishdb.js`, `js/weather.js`, `js/geocode.js`, `js/spots.js` | Data loaders and client state: binary lake tile decoder & point-in-lake lookup, MidFish survey loader, Open-Meteo forecast/archive client + angler weather overrides, Nominatim/Overpass geocoding + lake-name aliases, and `localStorage` spot/reading logs. |
| `js/app.js`, `js/trip.js`, `js/map.js`, `js/bitechart.js`, `js/references.js` | UI wiring, Trip Planner (multi-day scouting, moon-window presets, per-day overrides, saved trips), Leaflet map, responsive SVG bite chart, and References filters. |
| `data/species.json`, `data/lake_names.json`, `data/references.json` | Editable species profiles (30 profiles; field guide in `data/README.md`), hand-maintained lake-name aliases, and generated research references. |
| `data/lakes/`, `data/fish/` | Prebuilt 1° spatial tiles: 63,459 LAGOS-US lakes (binary `LKT1` format with simplified outline polygons, 900 tiles) and 7,825 lakes with MidFish survey summaries (152 JSON tiles). |
| `tools/` | Offline Python data builders (`build_lakes.py`, `build_fish.py`, `build_references.py`, `read_filegdb.py`, `species_json.py`, `export_tables.py`), multi-threaded rating calibration/simulation tools (`rating_sim.mjs`, `rating_fit.mjs`), weather backfill scripts, and SSH deploy script (`deploy.ps1`). |
| `tests/` | 11 Node test suites and VM loader (`tests/load.mjs`). |

### Pinned Browser Libraries (CDN with SRI)
- Leaflet `1.9.4`
- Astronomy Engine `2.1.19`
- `@photostructure/tz-lookup` `11.7.0`

---

## Rating Model & Calibration

Each candidate window (four solunar periods plus dawn and dusk) is scored from three timing components — sunrise/sunset alignment (40%), solunar period (25%), and moon phase (35%, scaled by per-species `lunar.sensitivity`) — multiplied by weather, light, seasonal phase, turnover, and oxygen conditions (penalties in full, overlapping boosts tempered by rank, total capped at `×0.4`–`×1.6`). Hard stops (lethal surface water without a cool deep refuge, or critically low oxygen) score `0`.

The raw product is mapped to `1–10` through a piecewise-linear curve (`CURVE_KNOTS` in `js/scoring.js`) empirically fitted against multi-year simulations across ~178 lakes (2022–2024) using `tools/rating_sim.mjs` (worker threads + cached astronomical days) and `tools/rating_fit.mjs`.

- Plain-language walkthrough with a worked example: [`docs/HOW_THE_RATING_WORKS.md`](docs/HOW_THE_RATING_WORKS.md)
- Calibration reports across iterations: [`docs/calibration/`](docs/calibration/)

---

## Documentation

- [`docs/HOW_THE_RATING_WORKS.md`](docs/HOW_THE_RATING_WORKS.md) — Complete explanation of the rating formula, lake model, and species phases, keyed to exact source files and constants.
- [`docs/PROJECT_STATE.md`](docs/PROJECT_STATE.md) — Current feature inventory, calibration history, known limits, and roadmap.
- [`docs/PROJECT_NOTES.md`](docs/PROJECT_NOTES.md) — Detailed technical record of data builds, binary tile formats, modeling choices, and version history.
- [`data/README.md`](data/README.md) — Schema and editing guide for `data/species.json`.

---

## Data Sources & Attribution

- **LAGOS-US** (DEPTH, LOCUS, LIMNO, RESERVOIR; Environmental Data Initiative) — CC BY 4.0. Lake outlines simplified and packed into 1° binary tiles; summer trophic medians derived from 2000+ samples.
- **MidFish** (USGS Midwest Fish Survey dataset, 1937–2023) — CC0. Summarized per lake and species following MidFish CPUE inclusion rules.
- **Open-Meteo** — Hourly weather forecast and historical archive APIs (non-commercial use).
- **USGS / EPA Water Quality Portal** — Fallback trophic sample lookups for lakes without LAGOS-US measurements.
- **OpenStreetMap / Nominatim / Overpass** and **Esri** — Basemaps and fallback geocoding.
