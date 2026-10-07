# Solunar Tactical: Project Notes

> **Start with `docs/PROJECT_STATE.md`** (current state, open questions, what's next). This
> file is the detailed running record. Plans: `docs/plans/`. The rating explained for
> people: `docs/HOW_THE_RATING_WORKS.md`.

A running record of what the app does, how it's built, what was decided and why,
and what could come next. Written 2026-10-02 at version 1.4; updated 2026-10-03 for v1.5.

---

## 1. What the app is

A static web app (HTML/CSS/plain JavaScript, no build step) for planning fishing
and hunting around solunar periods, with:
- moon and sun timing
- weather
- lake data
- seasonal fish patterns for the target species

It is meant to be **hosted on a web server**. Run it locally through a web server,
such as the JetBrains built-in preview or `python -m http.server`, not by
double-clicking `index.html`. From disk (`file://`), the OpenStreetMap street map,
`data/species.json` and the lake tiles all fail to load. The Esri map layers still
work.

### Main cards (top to bottom)
1. **Target Area:**
   - Location: GPS, map pin, search, manual coordinates, saved spots.
   - Editable location name, with a note that names come from OpenStreetMap and can
     be wrong.
   - Map with Map (OpenStreetMap, default), Dark (Esri dark gray) and Satellite (Esri)
     layers. The matched lake's outline is drawn in orange.
2. **Mission:**
   - Date, and target species (23 profiles, grouped).
   - Species traits and notes.
   - A warning if `species.json` has problems.
3. **Solunar Activity:**
   - Times shown in the location's own time zone.
   - Day rating 1–10 with half stars (0–5; each point is half a star), best period, and a ▲▼✖• list of reasons.
   - Major periods (moon overhead/underfoot, about 2 hours) and minor periods
     (moonrise/moonset, about 1 hour), each with its own score, weather and a
     "☀ Aligns with sunrise/sunset" badge.
   - **Bite by hour (v1.5):** a bar per clock hour colored by rating, night shading, the
     major/minor windows underneath, a "now" line on today's date and "Best hours: …".
     Tap or hover a bar for its score and main reasons.
   - **Sun:** sunrise, sunset, solar noon (time and the sun's height), daylength with the
     change from yesterday, and civil/nautical/astronomical twilight start (dawn) and
     end (dusk). Far north it says "All night", "Never this dark" or "Never this light"
     when a twilight doesn't start or end that day.
   - Moon phase.
4. **Where to Look:**
   - The species' seasonal phase for the entered water temperature and the season.
   - Depth, with "Here: about X–Y ft" from the thermocline and a shallow-lake note.
   - Where, when, mood, a big-fish note, a check-regulations note on spawning phases,
     turnover advice, and a "Today's conditions" list: what today is like (e.g. "Bright,
     sunny day (20% cloud)", "Pressure falling (a front is coming)", "Today's best period
     is at night", "Water clarity about 16 ft (clear)") followed by the species' tip.
   - From the lake's fish surveys (v1.7): forage tips for the cisco, gizzard shad, smelt or
     alewife present (phase tip first), and a note when the target species was never
     recorded there.
5. **Weather** (Open-Meteo):
   - High/low, precipitation, wind, clouds.
   - Pressure with its 3-hour trend.
   - Past dates come from the historical archive; forecasts reach about 15 days ahead.
6. **Water Body:**
   - LAGOS lake data block: name, TSI badge, county/state, lake type, depth, acres,
     length, elevation, shoreline, streams.
   - **Fish in this lake (v1.7, MidFish):** survey years and the state lake id with a link
     to the MN DNR LakeFinder or WI DNR lake page; a card for the target species (catch
     rate with High/Typical/Low vs the state's lakes, sizes and share reaching quality to
     trophy length, years caught) or "not recorded"; every species as chips grouped Game /
     Pan / Rough / Forage / Other (▲ high, ▼ low catch rate), tap for details.
   - Trophic state: summer water samples on a sliding scale.
   - Lake layers and turnover panel.
   - Trophic dropdown: "X (Auto)" plus manual choices including in-between classes.
   - Surface water temperature.
   - Advanced: max-depth override, measured oxygen, turnover temperature override,
     thermocline (from sonar), temperatures at depth (rows), notes, "Save reading to
     spot log", and the spot log list.
   - Dissolved oxygen estimate (or measured).
7. **Footer credits:** Open-Meteo, Water Quality Portal, OpenStreetMap/Esri, LAGOS-US
   (CC BY 4.0), then "© 2026 - µTec LLC" and "Powered by microTec LLC" (same as the
   user's Dynamic 32-Bit Word Converter). Hovering the logo shows a "Powered by µTec LLC"
   tag (hidden under 640 px wide).

---

## 2. Working preferences (from the user)

- **Discuss first:** explain options and wait for a go-ahead before big changes.
  Answer questions before acting when asked to.
- **Commits:** the user commits. Stage the changes (`git add -A`) and provide a
  commit message; don't commit.
- **Units:** imperial (°F, ft, mph, inHg, acres).
- **Look:** a dark "tactical" theme. The accent green was muted to `#6dc993`; neon
  was too harsh. Badges use a tinted outline, not a solid fill.
- **No TSI in the Target Area name** (it lives in the Water Body card only).
- **Editable data:** species and environmental data should be easy to edit. JSON
  is fine; binary is fine for bulk numeric data.
- **Detail:** wants as much detail as possible in the species content, built on
  research from many source types (studies, agencies, magazines, blogs, video
  titles), with conflicts flagged.
- **Local research folder:** `reference_only/` (git-ignored) holds downloads and
  research notes.
- **Sessions:** may hit token limits, so keep docs like this one current.

---

## 3. Code layout

| File | Role |
|---|---|
| `index.html` | Markup for all cards; loads CDN libraries (pinned, with integrity hashes) and the `js/` scripts in order. |
| `style.css` | Theme (CSS variables), layout, responsive rules. |
| `js/timezone.js` | Time zones via Intl plus tz-lookup: zoned day bounds, formatting. |
| `js/solunar.js` | Astronomy Engine: transits, rise/set, moon phase (signed days from new/full), periods and windows, sunrise/sunset alignment badges. |
| `js/weather.js` | Open-Meteo forecast and archive (hourly, imperial), pressure trend, day summary. |
| `js/fishdb.js` | Loads `data/fish/` (index + the tile for a lake's center; tries the neighbor tile near an edge) and words the summaries: abundance labels, catch/size lines, grouping, target-species entries, agency links. |
| `js/lakedb.js` | Loads `data/lakes/` tiles, decodes the binary format, finds the lake containing the pin (or within 150 m of shore). |
| `js/lake.js` | Trophic state: LAGOS values, or the Water Quality Portal limited to sites on the matched lake (2 mi from the pin without an outline). TSI sliding scale, oxygen saturation and estimate. |
| `js/species.js` | Loads and validates `data/species.json` (defaults merge, phases, turnover effect); `phaseFor()`. |
| `js/turnover.js` | Stratification class, season, turnover temperature, thermocline estimate or measurement, phase label, rating factor. |
| `js/scoring.js` | Day rating: solunar score × conditions (pressure, wind, light, rain, full-moon night shift, seasonal phase activity, turnover, spawn-moon bonus, oxygen), hard stops, labels, stars. `scoreHours()` scores every clock hour for the chart. |
| `js/bitechart.js` | Draws the hour-by-hour SVG chart (redraws at the container width on resize). |
| `js/geocode.js` | Nominatim search and reverse lookup (throttled to 1 request/s) plus an Overpass "which lake contains this point" fallback (5 s limit). Used only when the pin isn't on a LAGOS lake. |
| `js/spots.js` | Saved spots in localStorage (`solunar.spots.v1`): name, region, lat/lon, lakeId (LAGOS id, v1.11), trophic choice, maxDepthFt, turnoverTempF, and a `log` of readings `{date, time, surfaceF, profile[{depthFt,tempF,doMgL}], thermoclineFt, notes}`; trend and latest-reading helpers; `sameLakeSpot()` finds an existing spot on the same lake. |
| `js/map.js` | Leaflet map, draggable pin, layer switcher, lake outline. |
| `js/app.js` | Wires everything: location flow, rendering, rating, Where to Look, spot log. |
| `data/species.json` | Species profiles (see section 6). |
| `data/README.md` | Field guide for editing `species.json`. |
| `data/lakes/` | `index.json` plus 900 binary tiles (about 24.7 MB total, 16.9 MB gzipped; median tile 14 KB, largest 232 KB / 160 KB gzipped; only the tile under the pin loads). |
| `tools/build_lakes.py` | Builds `data/lakes/` from the LAGOS-US downloads (standard library only, about 3 minutes; `--include` picks the lakes). |
| `tools/read_filegdb.py` | Exports Esri file geodatabase attribute tables to CSV (standard library only). |
| `tools/build_fish.py` | Builds `data/fish/` from MidFish (needs `pip install duckdb`; about 75 s). See section 4. |
| `tools/fish_species_map.json` | Editable species dictionary for the fish build: MidFish names and aliases → one code, display name, app species id, group (game/pan/rough/forage/other), length categories (`psd`), `maxIn`, `forage`, `preferTargeted`; `exclude`/`excludePatterns`; `stateExclude`. |
| `data/fish/` | `index.json` (species names, gears, credits) plus 152 JSON tiles (14 MB raw, median tile 23 KB; largest ~777 KB raw / ~114 KB gzipped), keyed by the LAGOS lake center on the same 1° grid as `data/lakes`. Read by `js/fishdb.js`. |
| `tests/*.test.mjs` | Node built-in test runner (`npm test`, Node 18+; no dependencies). `tests/load.mjs` runs the browser scripts in a VM context with stub `fetch`/`localStorage`. Covers TSI, turnover, thermocline, phases, hourly scoring, spot log, lake tile decoding and point-in-lake lookup (the stub `fetch` also reads binary files). |
| `package.json` | Only holds the `npm test` script; the app has no build step or dependencies. |
| `docs/HOW_THE_RATING_WORKS.md` | Plain-language explanation of the rating, lake model, phases, chart and fish data, with a worked example. |
| `tools/species_json.py` | Reads/writes `species.json` in its hand-edited layout (`--check` verifies the layout). Use it for scripted edits. |
| `tools/export_tables.py` | Writes spreadsheet (CSV) views: `docs/tables/species_settings.csv`, `species_phases.csv`, `species_tips.csv`, and `build/tables/lake_fish.csv` (97k rows, git-ignored). |
| `docs/PROJECT_NOTES.md` | This file. |

**Pinned libraries (CDN):**
- Leaflet 1.9.4 (cdnjs)
- astronomy-engine 2.1.19 (jsDelivr)
- @photostructure/tz-lookup 11.7.0 (jsDelivr)

All three have SRI hashes.

---

## 4. Data sources

| Source | Used for | Notes |
|---|---|---|
| Astronomy Engine | Moon/sun events, phase | Runs in the browser. |
| tz-lookup | Lat/lon → time zone | Offline. |
| Open-Meteo | Hourly weather, elevation | Free, no key. Forecast API for today−2 to +15 days; archive API for older dates. Non-commercial terms. |
| OpenStreetMap tiles | Default "Map" layer | Need a Referer (fails from `file://`); fine when hosted; light use only. |
| Esri basemaps | Dark gray and Satellite | Work everywhere. Esri terms expect an ArcGIS key for production use; tolerated without one. |
| Nominatim | Place search, reverse names | 1 request/s policy. |
| Overpass API | Lake containing a point | Often overloaded (504s). Only a fallback now. |
| USGS/EPA Water Quality Portal | Trophic data for lakes without LAGOS data | CSV; CORS OK; filtered to sites on the lake outline. |
| **LAGOS-US** (EDI) | Lake data file | DEPTH edi.1043.1, LOCUS edi.854.1, LIMNO edi.1439.5, RESERVOIR edi.1016.2. All four are CC BY 4.0 (from each package's EML "Intellectual Rights"; LOCUS confirmed 2026-10-02 from `locus_metadata.xml`). Credit LAGOS-US in the footer. |
| MGLP crosswalk (from GLAHF) | LAGOS id ↔ state lake ids | `reference_only/mglp_crosswalks_csv/` (exported with `tools/read_filegdb.py`): WI WBIC, MN DOWLKNUM, MI MDNRID, SD, IA, IN, HydroLAKES. Not used in the app yet. |
| GLAHF hub (hub.glahf.org) | Great Lakes layers (future) | 187 datasets: spawning atlas, reefs, substrate, bathymetry, temperatures, upwelling. Download **GeoJSON** for spatial layers and **CSV** for tables; avoid Shapefile, KML and Access/FileGDB. |

### Fish data build (`tools/build_fish.py`, 2026-10-03)
- **Source:** MidFish hive (60.3M fish records) plus its `abundance_product.csv` and
  `cpue_inclusion_table.csv`, in `reference_only/midfish/`. MidFish's filtering code:
  github.com/linkx168/CASC_Fish_Climate (`c_*_Filtering_for_CPUE.Rmd`); our rules mirror it.
- **Lake matching:** state id through the MGLP crosswalks (8,752 MidFish lake ids), else
  NHD id via LOCUS `lake_information.csv` (409); 614 unmatched. Result: **7,825 LAGOS
  lakes** (MN 4,073, WI 2,035, SD 479, MI 450, IL 304, IA 258, IN 229). Sub-basins merge
  into their LAGOS lake (ids kept in `src`).
- **Per lake and species:** presence (count, years); catch rate (CPUE) with gear, unit,
  years and percentile among the state's lakes with that species (same gear/unit/survey
  kind); size from the last 10 measured years (median of stock-length fish and up, max,
  all-time max and year, PSD-style % reaching quality/preferred/memorable/trophy); forage
  list.
- **Catch-rate rules:**
  - The 8 species MidFish rates (largemouth/smallmouth bass, walleye, pike, perch,
    bluegill, black crappie, cisco) come straight from its abundance product.
  - Other species, from the records: an effort counts for a species only if it counted
    it (target names the species, its family — gamefish, panfish, basses, escocid_percid,
    centrarchid, non_gamefish — or all species; no target → 4+ species recorded), or the
    species was caught somewhere in that survey. Minnesota: standard survey types only,
    except surveys naming the species. Month windows from the inclusion table (exempt for
    surveys naming the species). Juvenile/recruitment surveys skipped.
  - Targeted surveys are compared only with targeted ones; muskie, tiger muskie and lake
    sturgeon prefer targeted surveys (`preferTargeted`).
  - Gear: of the state's 2 best gears for the species (by lakes covered), the lake's most
    recent. Median of the last 3 survey years.
  - A zero catch rate is dropped when the species was caught in the lake in or after
    those years (would mislead); kept when it means "not caught since …".
- **Data fixes:** Minnesota "chinook salmon" (539 lakes, avg 5 in) is miscoded → excluded
  there. Rows MidFish flags as likely duplicates (fish re-listed from age studies) are
  skipped. Lengths past the species' plausible max (`maxIn`, else trophy × 1.25) are
  dropped; walleye capped at 34 in (Geneva had one 36.0 in record from 2015 spring netting
  with no weight and unknown sex; its real big fish run 29–31 in at 10–14.5 lb).
- **Checks (sample):** Vermilion muskie 1.93/net night in targeted spring netting (96th
  percentile, 20% over 50 in); Leech 0.46 (73rd); Mille Lacs muskie 23% over 50 in; Geneva
  muskie 0.13/net night fyke (64th) and cisco present; Delavan bluegill 75/hr electrofishing.
- **Limits:** MidFish ends 2023 (MN 2022, MI 2019); Michigan has no muskie records; some
  catch rates are old (years shown with each).

### Lake data build (`tools/build_lakes.py`)
- **Lakes included (`--include`, v1.12):** the default `named10` rule takes every lake with
  measured depth (17,675) or summer trophic data (16,634), 23,533 in all ("data", the old
  option A), plus every named lake (GNIS name, else LAGOS name) of 10 acres or more:
  39,196 more, plus every lake with MidFish fish surveys (`data/fish/`, 730 more that are
  unnamed or under 10 acres): **63,459 lakes**, 60,433 named. The added lakes have name, place, size,
  shape, reservoir class and outline only; their depth and trophic fields are missing.
  Other rules: `data`, `all10` (every lake of 10 acres or more) and `all` (all 479,950).
  - Why named10: it gives a name and outline to any reasonable fishing lake for about
    +9 MB. Unnamed lakes of 10+ acres would add about 16 MB more (plan estimate).
  - MidFish fish-survey lakes that a pin can now match: all 7,825 (was 5,812). The build
    reads their ids from `data/fish/` (`--fish`), so run `build_fish.py` first when both
    change; the fish build reads LOCUS itself, not the lake tiles.
  - Some added names aren't fishing lakes: mine tailings basins (MN Iron Range),
    wastewater and industrial ponds, numbered stock or irrigation reservoirs ("3
    Reservoir", "Delta Lake 2"). Kept for now: they're real water bodies, and a pin there
    should name them correctly.
- **Joined fields:**
  - name, state, county, lat/lon, elevation
  - max/mean depth, area, perimeter, convex-hull length/width, mean width,
    shoreline development
  - summer (Jun–Sep, 2000+) medians of clarity (Secchi), chlorophyll and
    phosphorus, plus TSI
  - DOC and color medians, sample counts, year range
  - reservoir class (NL, RSVR_A = human-made *or a natural lake with a large dam*,
    RSVR_B = human-made), connectivity, glaciated
  - **outline polygons** from `LAGOS_US_RESERVOIR.gpkg`: Albers EPSG:5070
    converted to lat/lon with Snyder's inverse formulas, Douglas–Peucker simplified
    at 20 m, rings under 0.5 ha dropped, 17.7M → 2.05M points
- **Tile format "LKT1":** 1° tiles (a lake goes in every tile its outline touches).
  Header, then a string table, fixed records (layout listed in `index.json`), then
  outlines (int32 start point plus int16 deltas, 1e-5°). Point-in-lake uses the
  even-odd rule, so islands are excluded. The build stops if a tile would pass the u16
  limits (65,535 lakes or strings); the fullest tile has 1,033 lakes.
- **Build numbers (named10, 2026-10-03):** 26.7M → 3.10M outline points; 900 tiles,
  24.7 MB raw, 16.9 MB gzipped; median tile 14.3 KB; largest `48_-93` (Rainy Lake area)
  232 KB raw, 160 KB gzipped; 164 s. Most outline points: Fort Peck Lake 22,193 (95
  rings), Rainy Lake 21,695 (838 rings); Kentucky Lake, Fort Peck and Sakakawea span 6
  tiles each. 1,424 names are shared by 2+ lakes in one tile (Mud Lake, Long Lake, …);
  lookups go by outline, so this doesn't confuse the app.
- **`--include data` reproduces the old tiles byte for byte** (checked 2026-10-03).
- **Spot checks** (printed ok/FAIL by the build): Geneva TSI 38.3 / 135 ft; Delavan
  52.1 / 56 ft; Mille Lacs 46.2 / 43 ft; Vermilion 46.3 / 44 ft (looks low, so use the
  override); Mendota 55.6 / 83 ft. Outline-only lakes: Silver Lake (Walworth Co., WI,
  86 acres), Elkhorn Lake (WI, 29 acres), Nelson Lake (Crow Wing Co., MN, 307 acres),
  Lemans Lake (Hennepin Co., MN, 60 acres). Left out: Lake Como (Hennepin Co., MN,
  7.7 acres). Fish-survey lakes: an unnamed 121-acre lake in Kenosha Co., WI, and Hart
  Lake (St. Louis Co., MN, 9.5 acres). The Great Lakes are **not** in LAGOS.
- **Re-run:** `python tools/build_lakes.py` from the repo root (sources in
  `reference_only/`). Debug copy goes to `build/lakes.json` (git-ignored).

---

## 5. Models and key numbers

### Solunar and the rating (`js/scoring.js`)
- **Windows:** major ±60 min, minor ±30 min, twilight ±60 min.
- **Solunar score:** `1 + 9 × (0.45·phase + 0.55·period)`, then pulled toward 5.5 by
  `lunar.sensitivity`.
  - Phase: new/full moon influence fades out over 5 days.
  - Period: type weight × (0.35 + 0.65 × closeness to sunrise/sunset), where
    closeness is full credit within 30 min and none beyond 120 min.
- **Conditions multiply the score**, combined and capped at ×0.4–×1.6:
  - pressure (3-hour change; steady below 0.02 in, full effect at 0.06 in;
    post-front high pressure at 30.20+)
  - wind vs. the species' ideal range
  - light (daytime only): brightness = clear sky × sun height (full glare from 50° up), ×
    `lowLightPreference`; bright high sun at 1 PM hurts light-shy fish more than bright low
    sun at 8 AM (v1.9)
  - night (after sunset): the phase's `night` value, else the species' `light.night`
    (1 = no difference; v1.9, research in `reference_only/research/research-night-feeding.md`
    and the angler pass `research-night-angler-pass.md`). A night bonus (value above 1) is
    scaled by lake clarity (full at 10+ ft, 60% at 6 ft, 25% at 3 ft; unknown 75%) and the
    preceding daylight's cloud (full after ≤30% cloud, half after ≥80%; unknown 85%)
    (v1.10). Penalties (daytime feeders) aren't scaled.
- **Full explanation for people:** `docs/HOW_THE_RATING_WORKS.md` (every factor and number,
  a worked example computed by the real code, where each piece lives).
  - heavy rain (0.25 in/hr or more)
  - full-moon night shift
  - **seasonal phase activity**
  - **turnover**
  - spawn-moon bonus
  - oxygen
- **Hard stops** (period drops to 1): `lethalMax` water temperature, or oxygen below
  75% of the species minimum.
- **Labels:** POOR below 3, FAIR 3–5, GOOD 5–6.5, VERY GOOD 6.5–8.5, EXCELLENT 8.5+.
  Stars = score ÷ 2, rounded to half stars (1 = ½, 5 = 2½, 9 = 4½, 10 = 5 of 5).
- **Hourly scores (`scoreHours`):** each clock hour is sampled at its middle.
  - Period value: a period's full value inside its window, fading to 0 within 60 min
    past either edge; the strongest period wins.
  - Dawn/dusk without a period: 0.3 × closeness to sunrise/sunset.
  - The moon-phase part is scaled by how close a period is (dawn/dusk alone get half),
    so hours between periods score low.
  - Conditions use that hour's weather and oxygen. Inside a period the hour scores the
    same as the period (tested). The day rating still comes from the periods.
  - "Best hours": runs of hours within 10% of the top hour and at least 5 (GOOD), up to 3.

### Trophic state on a sliding scale (`js/lake.js`)
- **Carlson TSI:**
  - SD: 60 − 14.41·ln(m)
  - CHL: 9.81·ln(µg/L) + 30.6
  - TP: 14.42·ln(µg/L) + 4.15
- **Classes:** below 40 oligotrophic, 40–50 mesotrophic, 50–70 eutrophic, 70+
  hypereutrophic. Within 3 points of a boundary it reads "near X", e.g. Geneva
  "Oligotrophic, near mesotrophic".
- **Manual choices map to TSI:** oligo 35, oligo–meso 40, meso 45, meso–eu 50,
  eu 60, hyper 75. Dystrophic is a flag.
- **Stained-water note:** color 40+ PCU or DOC 10+ mg/L.
- **Murky-for-its-algae check:** if clarity's TSI exceeds the nutrient TSI by 10+,
  classify from nutrients only.
- **Oxygen:** saturation from Benson & Krause plus elevation (Open-Meteo, or LAGOS
  if weather is missing). The mean fraction and day/night swing are interpolated by
  TSI (swing scaled by warmth above 50°F; lowest about 5 AM, highest about 5 PM).
  - Status: Good 6.5+, Marginal 4–6.5, Low below 4 mg/L.

### Turnover (`js/turnover.js`)
- **Stratification:**
  - Lathrop–Lillie `(zmax_m − 0.1)/log10(area_ha)`: above 3.8 stratified, above 3.0
    intermittent, otherwise mixed; zmax under 3 m always mixed.
  - With max depth only: 30 ft+ stratified, 16–30 ft intermittent.
  - Unknown depth: probability by TSI (0.75 → 0.25).
- **Season:** cooling from Aug 1 (Aug 15 below 36°N) through Jan 31, with the
  southern hemisphere shifted. A spot-log trend (±2°F over 14 days) overrides it.
- **Turnover temperature:** 53°F at 43°N, ±0.5°F per degree of latitude, −1°F if
  over 100 ft deep, +1°F if under 40 ft deep. Clamped 46–62°F; the user's value
  overrides it. The "turnover likely" window is ±3°F (Geneva about 49–55°F, Delavan
  about 50–56°F, which fits the user's "low to mid 50s").
- **Phases:**
  - Cooling: stratified (more than 12°F above the turnover temperature), pre (3–12°F
    above), turnover (±3°F), post (below).
  - Warming: spring turnover (lakes at 40°N+, surface 46°F or below), else stratified.
  - A depth reading (surface vs. bottom within 3°F = mixed) overrides the estimate.
- **Multipliers:**
  - Turnover: TSI 35 → 0.85, 45 → 0.75, 55 → 0.65, 70 → 0.55; dystrophic 0.75.
  - Scaled by species `turnover.effect` (full, twoThirds, half, none; positive =
    1.08; scatterThenBreakout = 0.85, then 1.15 after).
  - Pre-turnover 1.08 north of 40°N; post-turnover 0.95 just after, then 1.10
    (1.03 below 43°F); spring turnover 0.95 (0.90 if TSI 50+).
  - Blended by the probability that the lake stratifies.
- **Thermocline:**
  - Entered value, else the steepest drop in a depth reading (≥ 2°F per 3 ft), else
    Hanna `0.569·L^0.336` with L = √area in metres (late-summer depth), ×0.7 for
    dystrophic lakes. Geneva about 32 ft in mid-August.
  - **Month factor (v1.5)** on the estimate, by day of year: May 1 ×0.5, mid-June ×0.65,
    mid-July ×0.85, mid-August ×1.0, mid-September ×1.15, mid-October ×1.3 (clamped;
    southern hemisphere shifted 6 months). Capped at half the max depth, or more in
    fall (× the factor).
  - No estimated thermocline during spring turnover, fall turnover or after it (an
    entered or measured one is still shown).

### Seasonal phases (`Species.phaseFor`)
- Picks the phase whose band contains the surface temperature and matches the
  season (season-specific phases win over `any`). Outside every band, the nearest
  band is used.
- The phase marked `turnover` is used when the lake model says turnover.
- The surface temperature comes from the typed value, else a spot-log reading within
  2 days. Logged depth profiles are used for 10 days.

---

## 6. Species data (`data/species.json` v2)

- **Profiles:** 30: General plus 29 species. Added 2026-10-03 (research in
  `reference_only/research/research-new-species.md`): White Bass, Sauger, Burbot (Eelpout,
  `deepWater`), Bullheads (black/yellow/brown, Pan fish), and a new "Rough fish" group:
  Common Carp, Buffalo (bigmouth/smallmouth), Freshwater Drum (Sheepshead). Forage tips
  (`forage`, species- and phase-level) for 18 predators keyed by cisco, gizzard_shad,
  rainbow_smelt, alewife (shown once the app reads data/fish).
- **Original 23:**
  - Largemouth, Smallmouth, Striped Bass, **Hybrid Striped Bass (new)**, Walleye,
    Yellow Perch, Northern Pike, Muskie
  - Rainbow, Brown, Brook and Lake Trout
  - Channel, Blue and Flathead Catfish
  - Black and White Crappie, Bluegill, Redear, Pumpkinseed, Green Sunfish, Rock Bass
- **Each has:**
  - lunar, pressure, wind, light, waterTempF, oxygen and turnover settings
  - `conditions` tips
  - 7–9 `phases` with temperature bands, direction, activity, depth, where, when,
    mood, thermocline band, big-fish notes and closed-season flags
  - optional `spawnMoonBonus` (bluegill, redear) and `releaseWarningF` (muskie 78,
    striper 77)
- **Corrections applied from the research:**
  - walleye optimal 64–77
  - perch lunar 0.2 (daytime feeders)
  - pike lunar 0.3
  - flathead fullMoonWeight 0.2
  - bass pressure sensitivity 0.5
  - lake trout 46–54
  - rainbow 55–65
  - blue catfish: winter is prime (activity 1.3)
- **Big-fish differences** are noted per phase rather than as separate species, at
  the user's request (pike, muskie, bass, walleye, bluegill and others).
- **Activity multipliers** are design proposals ordered by the research, accepted
  "for now" by the user.

### Research (all in `reference_only/`, git-ignored)
- `1-Physoclistous_vs_Physostomous_Anatomy.md` and `2-dissolved_oxygen.md`: the
  user's original notes.
- `3-where_to_look_and_turnover_draft.md`: the combined draft (phases, turnover
  model, open questions).
- `research/research-*.md`: six researcher write-ups (bass, percids/esocids, trout,
  catfish, panfish, turnover), about 270 sources with URLs and confidence notes.
- **Key findings:**
  - Phase depends on the temperature *trend*, not just the value.
  - Turnover disrupts fishing for about 1–2 weeks and is worse in fertile lakes.
  - The muskie moon effect is study-backed (342k catches).
  - No study shows a direct barometric effect on bass.
  - Summer walleye sit in about 73°F water and feed at night.
  - Stripers follow the 64–72°F layer that has oxygen.
  - Blue catfish are cold-active.
  - Bluegill and redear spawn near the full moon.
- **Limits:** no videos were watched (titles only); Grok wasn't available; some
  claims come from abstracts.

### Lake-data and other earlier research
- The LAGOS DEPTH, LOCUS, LIMNO and RESERVOIR downloads, and the MGLP crosswalk
  `.gdb` plus its CSV export, are in `reference_only/`.
- **Full LOCUS package** (`reference_only/edi.854.1_ LAGOS-US LOCUS_FULL/`, 6.5 GB zip,
  extracted 2026-10-03):
  - `gis_locus_v1.0_gpkg/gis_locus_v1.0.gpkg` (19 GB, EPSG:5070) has five layers:
    `lake` (outline polygons for **all 479,950 LAGOS lakes** of 1 ha or more, keyed by
    `lagoslakeid`), `lake_as_point`, `ws` (watersheds), `nws` (network watersheds) and
    `catchment`. Only `lake` matters for the app.
  - `gis_locus_v1.0_gdb/` (5 GB) is the same data as an Esri geodatabase (a duplicate).
  - `LAGOS_GIS_Toolbox-2.0-Beta/` is the LAGOS team's ArcGIS processing code (not
    needed).
  - Same CSVs as before, plus the user guide PDF and full EML metadata (CC BY 4.0).
- **MidFish** files (ScienceBase item 68a75ab9d4be02616520f462): `Abundance_Data_Files.zip`
  (8.6 MB, 8 species, no muskie), `Midwest_Hive_Data_Files.zip` (280 MB, every species,
  lengths/weights/ages/effort/gear), `Taxa_List.csv` (350 taxa; includes muskellunge,
  and the tiger muskie under three names: `tiger_muskellunge`,
  `northern_pike_x_muskellunge`, `northern_pike_x_musky`), `midfish_metadata_final.xml`.
- AI "lake intel" cost estimate (Claude API with web search, `$10/1,000 searches`):
  about $0.05–0.09 per lookup with Haiku 4.5, $0.08–0.15 with Sonnet 5.5, and
  $0.12–0.25 with Opus 5.5. Cache results per lake. Needs a small backend to hold
  the API key.

---

## 7. Decisions log (short)

- Imperial units only. Times in the location's time zone.
- Minor periods weigh more than major by default; new moon more than full (species
  override this).
- 1–10 score with 0–5 half stars (changed from 0–4 in v1.8: each point = half a star).
- Map: OpenStreetMap default, plus Esri Dark and Satellite (OSM won on detail; the
  app will be hosted).
- Lake naming: LAGOS outline match first; Overpass/Nominatim only as a fallback;
  the name is editable by the user.
- Removed the oxygen and temperature parsing from Water Quality Portal samples (too
  fragile). Water temperature is user input; measured oxygen is an advanced input.
- Water Quality Portal: no more 6-mile widening (it mixed Geneva and Delavan). With
  an outline it keeps only sites on the lake.
- Lake data option A (23,533 lakes) in binary 1° tiles; species data stays as
  readable JSON. v1.12: plus every named lake of 10 acres or more and every lake with
  fish surveys (63,459 lakes; same tile format). Tailings basins and waste ponds are kept
  (the user's call, 2026-10-03).
- Trophic state on a sliding TSI scale with "near X" labels and in-between manual
  choices.
- Don't assume every lake turns over: blend by the probability it stratifies.
- Turnover temperature recalibrated to the user's knowledge of Geneva and Delavan
  (low to mid 50s).

---

## 8. Known issues and limits

- **Vermilion depth:** LAGOS says 44 ft, which looks low. The override handles it.
- **Pins on land or on lakes not in the tiles** (unnamed, or under 10 acres): the
  2-mile Water Quality Portal search can mix nearby lakes, and OpenStreetMap naming can
  be wrong (a pin on Lake Como, Hennepin Co., MN, 7.7 acres, was named "Minnesota
  River"). Named lakes of 10+ acres are covered since v1.12.
- **Sub-basin names** (e.g. "Vermilion (East)"): not possible with LAGOS outlines.
  Needs Minnesota DNR hydrography sub-basin polygons (DOW xx-01/02) or Wisconsin
  equivalents.
- **Browser caching during development:** reload hard after updating JS files.
- **Saved spots and logs** are per browser (localStorage). There's no sync until a
  backend and accounts exist.
- **Thermocline month factor** is a smooth seasonal curve; it doesn't use the year's
  actual weather (a hot spring stratifies early), and southern reservoirs stratify
  earlier than the curve assumes.
- **Hourly chart:** night-feeding species (walleye in summer, catfish) aren't boosted at
  night beyond the full-moon effect; the phase "when" text says it instead. Could add a
  per-phase day/night preference later.
- **The "pre-turnover" multiplier** uses latitude only; southern creek-arm partial
  turnover isn't modeled.

---

## 9. Possible next steps

1. **Fish species present per lake:** use the MGLP crosswalk (LAGOS id → WI WBIC,
   MN DOW, MI ids) to attach state agency survey data (species present, catch
   rates, stocking) in the build. Research done 2026-10-03
   (`reference_only/research/research-state-fish-data.md`):
   - **MidFish** (USGS 2026, CC0, DOI 10.5066/P1337ZQC): survey CPUE and sizes for MN,
     WI, MI, IA, IL, IN, SD, 1940–2023, over 8,000 lakes; its lake ids join the crosswalk
     (MN 3,816/3,844, WI 1,345/1,409, MI 423/464). The 8.6 MB CPUE product covers 8
     species. **Start here; no license risk.**
   - **MN DNR:** richest (LakeFinder survey JSON by DOW, species list, regulations),
     but its license bars redistributing the data "in its entirety" for commercial
     purposes: ship derived summaries only, credit MN DNR, ask before monetizing.
   - **WI DNR:** open ArcGIS layers by WBIC (stocking, regulations, lake class);
     disclaimer only. Species abundance only on Find-a-Lake pages; no public CPUE.
   - **MI DNR:** open ArcGIS layers ("no restrictions") for stocking, contours, trout
     regs, Fish Atlas; don't scrape michigan.gov (its terms ban it). Stocking ids
     don't join the crosswalk directly.
2. ~~**Option B lake coverage**~~ (done in v1.12 for named lakes of 10+ acres; unnamed
   lakes would be `--include all10`).
3. **Great Lakes layer (GLAHF):** spawning atlas, reef points, substrate,
   bathymetry, monthly surface temperature and upwelling (download as GeoJSON or
   CSV), since LAGOS excludes the Great Lakes.
4. **Sub-basin naming:** Minnesota DNR `dnr_hydro_features_all` sub-basin polygons,
   showing "Main Lake (Sub-basin)".
5. **Spawn and seasonal alerts:** e.g. the bluegill full-moon window, a turnover
   watch from the spot log trend.
6. **Wikidata enrichment:** alternate names ("Geneva Lake" vs "Lake Geneva") and
   Wikipedia links.
7. **AI lake intel** (optional): summarized fishing reports per named lake, cached.
   Needs a backend.
8. **Hosting:** a backend for accounts and syncing spots/logs, and possibly an
   Esri key for production map use.
9. **Measured-trend turnover confidence** score from the spot log.
10. ~~Day/night preference per phase~~ (done in v1.9).
11. **More tests:** Solunar (needs Astronomy Engine in Node), oxygen estimate, LAGOS tile
    decoding.

### Ideas backlog (from the user, 2026-10-03)
Recorded so they don't get lost; not started unless noted.

12. **Muskie data (must-have; the user fishes muskie).** The MidFish CPUE file has no
    muskie, so use the 280 MB MidFish hive (all species) for muskie presence, survey
    catch and sizes. Caveat: standard nets catch few muskie, so survey CPUE undersells
    muskie lakes. Add muskie-specific sources: MN DNR "Muskie Lakes" layer (Geospatial
    Commons), WI muskie lake regulations layer (MUSKELLUNGE_AND_HYBRIDS column) and WI
    Ceded Territory muskie population estimates (public FMIS report pages).
    - **MidFish hive explored 2026-10-03** (DuckDB; results and script in
      `reference_only/research/midfish-exploration.txt` and `midfish-explore.py`):
      60.3M fish rows, 359 species names, ~8,400 lakes. Muskie in 842 lakes (WI 635,
      MN 179, IA 17, SD 8, IN 4; **none in MI**), 159k of 165k muskie measured; WI has
      1,417 targeted muskie surveys on 352 lakes. Forage: cisco 838+59 lakes, gizzard
      shad 270, rainbow smelt 53, alewife 9. Rough/other: common carp 1,843, bigmouth
      buffalo 530, smallmouth buffalo 115, freshwater drum 327, white bass 345.
      Lengths are mm or inches per row; MN and SD have no survey_id (group by lake,
      date and gear); `cpue_invalid` = y on 12.3M rows.
    - **Tiger muskie** = the sterile northern pike × muskie hybrid (one fish, not a
      separate species). It occurs naturally when muskie spawn over unfertilized pike
      eggs (pike spawn first). Agencies record it under several names (MidFish has
      `tiger_muskellunge`, `northern_pike_x_muskellunge` and `northern_pike_x_musky`,
      plus `muskie` vs `muskellunge`), so the build must merge the aliases.
13. ~~**Day/night preference per phase:**~~ (done in v1.9) a field like `"night": 0.6` (0 = day only,
    1 = night as good as day) so the hourly chart and rating boost night hours. Muskie
    feed at night, especially midsummer but other seasons too; summer walleye and
    catfish too.
14. ~~Sun height in the light factor~~ (done in v1.9).
15. **Forecast confidence:** weather skill falls off with lead time. Show a note and
    lower the weight of weather factors for far-out dates, e.g. days 1–3 reliable,
    4–7 fair, 8–15 rough (trend only); for past dates, note that it's archive data.
    Mark the rating "weather is a rough guess this far out".
16. **Trip planner:** pick a date range (and spots/species), see each day's rating, best
    hours and moon phase side by side, then save/share the plan. Uses the same models;
    far-out days lean on moon and season, with the forecast-confidence note.
17. **Tooltips / glossary:** explain terms where they appear (TSI, trophic states,
    thermocline, turnover, major/minor periods, zenith/nadir, CPUE, DO). Tap-friendly
    (an ⓘ button that toggles a short note) rather than hover-only `title` text.

---

## 10. Version history (summary)

- **v1.0:** original single-file app.
- **v1.1:**
  - location time zones, solunar windows, phase name, sun times, day rating
  - pinned libraries with SRI, input validation, city search choices
- **v1.2:**
  - split into `js/` modules; map picker; weather card; Water Quality Portal lake
    lookup; oxygen estimate; saved spots; editable name; tile-layer fixes
- **v1.3:** `species.json` with 21 species; scoring engine; species picker; half
  stars; logo fix.
- **(data):** LAGOS lake tiles and the build script; lake lookup in the app; outline
  on the map; max-depth override; TSI badge; softened green; FileGDB reader.
- **v1.4:**
  - sliding-scale trophic state; turnover model and Lake Layers panel
  - spot log with temperatures at depth; species seasonal phases (v2 data, Hybrid
    Striped Bass); Where to Look card
  - turnover, phase, spawn-moon and release-warning factors in the rating
- **v1.5:**
  - hour-by-hour bite chart (Scoring.scoreHours, js/bitechart.js)
  - thermocline month factor; no estimated thermocline while the lake is mixed
  - automated tests (`npm test`)
  - µTec LLC copyright and "Powered by" branding; LOCUS license confirmed CC BY 4.0
- **v1.6:**
  - Sun section: solar noon and altitude, daylength and daily change, civil/nautical/
    astronomical twilight (handles far-north summers and polar days/nights)
  - notes: tiger muskie naming, LOCUS full package contents, MidFish files, ideas backlog
- **v1.7:**
  - `tools/build_fish.py` + `tools/fish_species_map.json` → `data/fish/` (7,825 lakes)
  - 7 new species profiles and forage tips in `species.json`; striped and hybrid striped
    bass bladder corrected to closed
  - "Fish in this lake" section, forage tips and "not recorded" note in Where to Look,
    MidFish footer credit, `js/fishdb.js` with tests (36 tests)
- **v1.8:**
  - Where to Look: condition tips under a "Today's conditions" heading with plain labels
  - 5-star scale (each point = half a star)
  - removed the cards' backdrop-filter blur (cards painted late, leaving blank areas)
- **v1.9:**
  - night bite: `light.night` per species and `night` per phase (all 30 profiles; e.g.
    muskie 1.1, summer 1.25; summer walleye 1.4; flathead summer 1.5; perch 0.5; bluegill
    0.55); multiplies night hours and night solunar periods
  - light factor uses the sun's height (Solunar.sunHeight), wording "sun high at 42°"
  - 40 tests
- **v1.10:**
  - night values from the angler-literature pass (19 phase changes); muskie default 0.9
    (season unknown), late fall 1.0, summer 1.35, early fall 1.25; walleye, channel
    catfish, drum, rock bass and carp defaults trimmed by 0.1
  - night bonus scaled by lake clarity and how sunny the preceding day was
  - `docs/HOW_THE_RATING_WORKS.md`, `tools/export_tables.py` (CSV tables in `docs/tables/`),
    `tools/species_json.py`; scoring.js header outlines the algorithm; 41 tests
- **v1.11:**
  - night rule only in full darkness (sun more than 6° below the horizon); dawn periods
    were being counted as night (Geneva muskie 4.8 → 5.4 without a water temperature)
  - saving a spot on a lake that already has one offers to move that spot (one spot per lake
    under 500 acres; within 0.5 mi on bigger lakes; 0.25 mi when no lake matches); spots
    now store `lakeId` (LAGOS id)
  - `docs/PROJECT_STATE.md` (handoff), `docs/plans/WEATHER_STORY_PLAN.md`,
    `docs/plans/ALL_LAKES_BUILD.md`; 43 tests
- **v1.12:**
  - all-lakes build: `tools/build_lakes.py --include` (default `named10`): every named lake
    of 10 acres or more gets its name, outline, size and county (62,729 lakes, was 23,533;
    `data/lakes/` 15.5 → 24.6 MB); spot checks print ok/FAIL and cover outline-only lakes
  - Water Body: the "not in LAGOS-US" text gives the new coverage
  - Water Body (after the build commit): a lake without a recorded depth shows a quiet note
    ("Max depth isn't on record for this lake. If you know it, enter it under Advanced.")
    instead of a "Not measured" fact; the first version of the note said "No depth or water
    quality data" in the accent color and read like an error. "1 samples" → "1 sample".
  - Lake layers: unknown-depth wording no longer repeats "depth unknown"
  - `tests/lakedb.test.mjs` (tile decoding and point-in-lake); `tests/load.mjs` fetch stub
    reads binary files; 47 tests
  - (after the build commit) every MidFish lake is included too (730 more, 63,459 in all);
    "max depth isn't on record" note; "1 sample" wording; 48 tests
- **v1.13 (2026-10-07):**
  - **Rating rework and calibration** (details: `docs/PROJECT_STATE.md` §6,
    `docs/HOW_THE_RATING_WORKS.md`, `docs/calibration/`):
    - timing = sunrise/sunset 40% + solunar periods 25% (minors 1.0, majors 0.9, muskie 0.8;
      muskie windows 30 min before moonrise / after moonset) + moon phase 35% × sensitivity
      (floor 0.6); dawn and dusk are day-rating candidates
    - conditions: penalties in full, boosts tempered 1/0.9/0.8/0.7, capped ×0.4-1.6; season
      boosts count 20%, lows 60%; wind ×1.05 in range (daylight, not in the spawn), calm neutral
      except `calmPenalty`, capped by lake size; moonlight only with the moon up (sign per
      species), no next-day penalty; thunderstorms warn only; lethal water ×0.75 with a cool
      refuge, else 0
    - fitted rating curve (`CURVE_KNOTS`, draft5-all, 178 lakes): perfect timing in ordinary
      weather ≈ 9.3 (the user's call); targets 10 on 1-3 days/yr, 9.5 3-6, 9 8-12, 8 15-25
    - research applied: phase activity (creel, tournaments, bioenergetics), wind, moon (remaining
      species), muskie pre-spawn and fall values, spawn date gates, phase splits, turnover by
      depth, water-estimate fixes (`js/watertemp.js`, used by the simulation)
    - tools: `tools/rating_sim.mjs` (labeled runs, baselines, dump; after the release: lakes in
      parallel worker threads with `--jobs` and a sun/moon cache, ~8x faster, same output),
      `tools/rating_fit.mjs` (re-rate from a dump, `--calibrate`)
  - **UI:** setup bar (location, mission date, species, water temp), rating hero with the bite
    chart and reasons, tabs (Where to Look, Timing, Weather, Lake, My Log); location picker
    dialog; Atkinson Hyperlegible Next font; your-weather override; About and References pages
    (`data/references.json`); deploy script
  - 71+ tests
