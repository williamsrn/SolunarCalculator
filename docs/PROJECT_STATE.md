# Project state and handoff (read this first)

Snapshot for picking the work back up in a new chat or after a compaction. Updated
2026-12-03 at **v1.14** (last code change 2026-10-14). The detailed running record is
`docs/PROJECT_NOTES.md`; the rating is explained for people in `docs/HOW_THE_RATING_WORKS.md`.

## 1. What this is

**Solunar Tactical**: a static web app (HTML/CSS/plain JavaScript, no build step, no
dependencies) for planning fishing around moon and sun timing, weather, lake data and the
seasonal patterns of the target species.

- **Run locally:** `python -m http.server 8765` in the repo root, then open
  http://localhost:8765. Opening `index.html` from disk breaks the data loads.
- **Hosting:** a static web host (Apache/LiteSpeed); deployed with `tools/deploy.ps1` over SSH,
  which also sends `.htaccess` (caching rules, §3).
- **Tests:** `npm test` (Node built-in runner, 79 tests in 11 files; nothing to install).
- **Data builds:** need Python 3 and the downloads in `reference_only/` (git-ignored).
  `tools/build_fish.py` also needs DuckDB (`pip install duckdb`).

## 2. How to work with the user

- **Commits:** the user commits. Stage with `git add -A` and give a commit message
  (first line ≤ ~70 chars, then bullets). Never commit yourself.
- **Discuss first:** explain options and wait for a go-ahead before big changes. Answer
  questions before acting when asked to.
- **Units and look:**
  - Imperial units throughout.
  - Dark "tactical" theme with green `#80e0a7` and amber `#ff9a3d` accents. Brightened a step
    on 2026-10-14 for older users (feedback: "a little brighter might help"); the old values
    are noted at the top of `style.css`. Colors are CSS variables in `:root`.
  - The user found Orbitron hard to read at small sizes: since v1.13 it is used only for the
    logo, card titles and the big score; everything else is Atkinson Hyperlegible Next.
- **Experience:** the user is an experienced Midwest angler and muskie fisherman. Their
  on-the-water knowledge has corrected the models several times (turnover temperatures,
  muskie night bite, tiger muskie, Geneva's big walleye), so ask.
- **Research style:** combine science and angler literature (magazines old and new,
  guides, forums), flag conflicts, and keep sources in `reference_only/research/`.
- **Data editing:** data should be editable without code (`data/species.json`, field guide
  `data/README.md`). For scripted edits use `tools/species_json.py`, which keeps the
  hand-edited layout. Spreadsheet views: `python tools/export_tables.py`.
- **Browser caching:** after changing JS during testing, force a reload (fetch with
  `cache: 'reload'`, then reload the page).
- **Docs:** keep this file, `docs/PROJECT_NOTES.md` and `docs/HOW_THE_RATING_WORKS.md`
  current; the user compacts chats often.

## 3. What the app does now (v1.14)

- **Layout:**
  - **Setup bar** at the top: location (a button showing the place; "Change location" opens
    the picker; the coordinates and their source under it, e.g. "42.5650, -88.5050 · GPS"),
    **Mission date** (with −/+ day steppers), species (every visit starts on "Pick a
    species…", not remembered, the user's call; the rating uses General until one is picked;
    the old saved choice `solunar.species` is removed) and **surface water temperature**.
    Four columns from 1000 px wide (lined up with the hero and tabs below); below that two
    columns that can shrink; under 480 px the date gets its own row.
  - **No GPS on the first load** (blocked, no fix or no GPS in the browser): the page shows
    the default lake, **Geneva Lake, WI** (42.565, -88.505, LAGOS 4394), with a quiet gray
    notice at the top of the setup bar ("ⓘ GPS blocked: showing Geneva Lake" / "To use GPS,
    allow it in site settings"; ✕ dismisses it; gone once a real location is set). The
    picker doesn't open by itself (the user's call: many people block GPS on purpose). GPS
    pressed in the picker and failing shows the reason there.
  - **First location on load** (GPS or the default lake) calls out the water temp and
    species, like a pick.
  - **Going to About or References and back** keeps what was entered: on `pagehide` the page
    saves a snapshot to sessionStorage (`solunar.page`, this tab only: location, spot, date
    if picked, species, water temp, trophic state, My Log fields and temps at depth) and
    restores it when reached by a link or Back (no GPS then). A reload starts fresh.
  - **Caching (deployed site):** `.htaccess` (sent by `tools/deploy.ps1`) makes browsers check
    for newer html/js/css/json on every load; before it the server sent no caching rules and
    phones mixed old and new scripts after an upload (pin names stuck on "Looking up..."). The
    local scripts and style.css carry `?v=2` to force one fresh download after that fix; with
    `.htaccess` in place there's no need to bump it on each deploy.
  - **Footer:** "About · Data sources, credits and references" only; the data credits are on
    the References page (with the LAGOS-US "changes made" note CC BY 4.0 asks for).
  - **Coordinates** can be typed or pasted in the picker's "Enter or paste coordinates":
    either box takes both ("42.565, -88.505"); brackets, braces, degree signs and other
    symbols are ignored, and an N/S/E/W after a number sets its sign. A pasted pair moves the
    pin at once.
  - **Lake names** that differ from LAGOS (`data/lake_names.json`, keyed by LAGOS id: name,
    other names, state, a point, a short note; read by `js/geocode.js`): the picker, setup
    bar and Lake tab show the name and note (Geneva Lake: "Often called Lake Geneva (the city
    on its shore)"). Search checks the other names first: with the state named ("Lake
    Geneva, WI") the lake is the only result; without, it's first in the list. No rebuild of
    the lake tiles needed; add entries by hand.
  - **Location picker** (`#loc-dialog`, a native `<dialog>`; full screen on phones, a centered
    card on wider screens): GPS button and saved spots at the top, then search (results over
    the map), the map, the picked name (editable) with coordinates and "Save spot", and
    "Enter coordinates" (folded). Picks only move the pin and look up the lake outline and
    name (a `draft`); after a pick "Tap DONE to use this location" shows above the buttons
    and Done pulses. **Done** applies the pick, **Cancel** / ✕ / Escape go back. Focus moves
    into the dialog and back to the button.
  - **After a new location** the water temp and species pulse amber with a short note. The
    water temp is kept on the same lake (same LAGOS lake id; with no lake match, pins within
    0.25 mi), even when empty, and cleared on a different lake ("Same lake: kept 68°F",
    "New lake: temp cleared", "Enter today's temp"); species says "Check the species" (or
    "Pick a species"). Also: a water temp entered with no species calls out species, and a
    species picked with no water temp calls out the water temp.
  - **Typed readings** (water temp, oxygen, max depth, turnover temp, thermocline; temps at
    depth too) apply when you leave the field or press Enter / ✓; ✕ or Escape puts the old
    value back; out-of-range values are refused ("Must be 32–105"). A note under the field
    confirms ("Rating 4.7 → 4.9") and the rating box pulses.
  - **Estimate notes:** each My Log field says whether the rating uses your value or an
    estimate ("Using estimate: ~51°F", "Using yours (estimate ~51°F)"); "?" buttons on the
    Lake tab's layers and oxygen boxes explain what's estimated.
  - **Short notes:** field notes are kept to one line at phone width (water column ~147 px).
  - **Hero:** the day rating, stars, best time, the hourly bite chart and the reasons
    (biggest effects first, 3 shown, "Show all").
  - **Tabs:** Where to Look (with species traits and fish in this lake), Solunar (periods,
    sun, twilight, moon; was "Timing"; an old `#timing` link or saved tab opens it and is rewritten to `#solunar`), Weather, Lake (lake data, samples, trophic state, layers, oxygen),
    My Log (the angler's readings: max depth, oxygen, turnover temp, thermocline, temps at
    depth, notes, spot log). The open tab is kept in the address (#lake) and on the device.
  - Side by side (hero left, tabs right) from 1000 px wide; stacked below that.
  - Fonts: Orbitron only for the logo, card titles and the big score; **Atkinson Hyperlegible
    Next** for everything else.
  - **Your weather** (Weather tab, "Adjust weather"): sky, rain (incl. thunderstorm), wind
    speed and direction, air temp, from a chosen hour to the end of the day; saved per lake
    and date (localStorage `solunar.wx.<lat>,<lon>.<date>`). Replaces the forecast in the
    rating (`Weather.withOverride`); with no forecast (too far ahead) it rates the day on the
    angler's weather alone. Thunderstorms give a bold warning only, no score drop (the user's
    call). Shown as a badge, a "Your weather" reason line and on the Weather tab.
  - **About page** (`about.html`): pitch, the research counts (from `RESOURCE_COUNTS.md`,
    safe wording), what it does, how the rating works, glossary, safety, credits.
  - **References page** (`references.html`, `js/references.js`): topics, type labels,
    search and filters, from `data/references.json` (built by `tools/build_references.py`).
  - **Trip Planner (tab 6):** multi-day scouting across any month and year; month navigator with New and Full Moon peak window milestone cards (±2 days); quick picks (`🌕 Full Moon (5d)`, `🌑 New Moon (5d)`, `7 Days`, `All Month`) in a clean 4-col / 2x2 grid; custom date range picker (Start Date – End Date) with `[-1d]` / `[+1d]` steppers; list extenders (`+ Add Day Before` / `+ Add Day After`) directly on the day cards list; Saved Trips manager (`💾 SAVE TRIP`, dropdown, delete button stored in `solunar.trips.v1`); bulletproof 2-tier responsive cards (header row + full-width details); Forecast (0–15d), Outlook (16d+ astronomical), and Past badges; amber tactical adjust badge (`.btn-adjust-badge`) for per-day weather (`solunar.wx`) and water temp (`solunar.water`) overrides; "Plan a trip" shortcuts in Hero and Picker; "View Day ➔" drilldown sets Mission Date and opens the Solunar tab (`#solunar`).
    - **Rating:** each planner day is rated by the main page's own `rateDay()` (app.js, passed to
      `Trip.init`), so a planner row and the main page show the same rating for the same date.
    - **Water temp:** a day's own temp (Adjust) wins on that day on both pages (the setup bar notes
      "Plan: 55°F this day"); other days use the temp typed in the setup bar, else a reading logged
      near that date. Adjust saves a water temp only if one is typed (blank = the setup bar's).
    - **Weather:** Adjust has a "From" hour like the Weather tab (kept when re-saved). Outlook days
      (no forecast) are quieter (dashed, grey) and say they're rated on moon, sun and season only;
      with the angler's weather they say "Your weather (no forecast yet)".
    - **Speed:** syncs only while its tab is open, once per burst of rating updates; weather is
      downloaded again only for a new lake or range. Moon quarters use the lake's local date.
    - The planner's month and range are kept in the About/References session snapshot.
- **Target Area:**
  - Pick a location by GPS, map pin, search or coordinates; editable name.
  - Saved spots, each with a reading log. New in v1.11: when you save a pin on a lake that
    already has a spot, it offers to move that spot instead of adding a duplicate. A lake
    under 500 acres counts as one spot; on a bigger lake only spots within 0.5 mi count;
    with no lake match, within 0.25 mi.
- **Mission:** date, plus 30 species profiles (game, pan and rough fish).
- **Solunar Activity:**
  - Day rating 1–10, 5 stars (score ÷ 2) drawn to the nearest quarter star, each cut where
    that share of its area is lit; the calibration targets still count half stars
    (`Scoring.starsFor`). Best period, reasons.
  - Major and minor periods with sunrise/sunset alignment.
  - Hour-by-hour bite chart.
  - Sun: sunrise, sunset, solar noon and its height, day length, civil/nautical/
    astronomical twilight.
  - Moon phase.
- **Where to Look:** the species' seasonal phase (depth, where, when, mood), "Today's
  conditions" tips, forage tips for the lake's cisco/shad/smelt/alewife, and a warning if
  the species was never recorded in the lake.
- **Weather:** Open-Meteo forecast (about 15 days) or archive.
- **Water Body:**
  - LAGOS-US lake data: depth, area, trophic state (TSI) and outline. Since v1.12 every
    named lake of 10 acres or more, and every lake with fish surveys, has a name, outline,
    size and county (63,459 lakes);
    most of them have no depth or TSI (a quiet note asks for the max depth if known).
  - Fish in this lake: MidFish surveys with catch rate vs. the state's lakes, sizes, and a
    DNR link.
  - Lake layers and turnover model, oxygen estimate.
  - Advanced: max depth, measured oxygen, turnover temperature, thermocline, temperatures
    at depth, spot log.
- **The rating** (full detail in `docs/HOW_THE_RATING_WORKS.md`):
  - solunar score × conditions (pressure, wind, light by cloud and sun height, night bite
    scaled by clarity and the day's sun, rain, moonlit night, season activity, turnover,
    spawning moon, oxygen)
  - the conditions total is capped at ×0.4–1.6
  - hard stops for lethal water or very low oxygen

## 4. Recent work (v1.5 → v1.14)

| Version | What |
|---|---|
| v1.5 | Hourly bite chart; thermocline month factor; tests |
| v1.6 | Sun details (solar noon, day length, twilight); MidFish fish build; 7 new species (white bass, sauger, burbot, bullheads, carp, buffalo, drum); forage tips |
| v1.7 | Fish in this lake; forage and not-recorded notes in Where to Look; striper bladders closed |
| v1.8 | "Today's conditions" tips; 5-star scale; removed the card blur (cards painted late) |
| v1.9 | Night-bite values per species/phase; light factor uses sun height |
| v1.10 | Angler-literature night values; muskie default 0.9; night bonus scaled by clarity and the day's sun; the explainer; CSV tables |
| v1.11 | Night rule only in full darkness (sun below −6°; fixes dawn periods counted as night); saved-spot "same lake" prompt; plan docs; this file |
| v1.12 | All-lakes build: `build_lakes.py --include named10` adds every named lake ≥ 10 acres (23,533 → 62,729 lakes; tiles 15.5 → 24.6 MB); lake tile tests (47). Staged after it: all 7,825 fish-survey lakes included (63,459 lakes, 24.7 MB); calmer "max depth isn't on record" note; sample-count wording; 48 tests |
| v1.13 | **Rating rework and calibration** (draft1–draft5, §6): timing = sunrise/sunset + periods (minors ahead) + moon phase; tempered boosts; fitted rating curve (`CURVE_KNOTS`); research-based phase activity, wind, moon and muskie fall values; spawn date gates; turnover by depth; cool refuge; hard stops = 0 stars. **New layout** (setup bar with water temp, rating hero, tabs), readable font, location picker dialog, **your weather** override, **About** and **References** pages, deploy script; simulation and fit tools (`tools/rating_sim.mjs`, `tools/rating_fit.mjs`); 71+ tests |
| v1.14 | **Trip Planner tab** (tab 6, `js/trip.js`): multi-day scouting across any month and year; month navigator with New & Full Moon milestone cards (±2d peak windows); presets synced to Mission Date; 2-tier responsive card layout; Saved Trips; `Weather.fetchRange` (batched forecast & archive); per-day water temp & weather overrides; "Plan a trip" shortcuts in Hero and Picker. Mission date −/+ steppers; 3 reasons shown |
| v1.14 fixes (2026-10-08 to 10-14) | Planner days rated by the main page's own `rateDay()` (a copied rating had drifted); planner only syncs while its tab is open (was 11 weather requests per location change); best-bite times, weather line, local moon dates, outlook rows, Adjust water/"From" hour; **quarter-fill stars**; place names asked of Overpass and Nominatim at once, never stuck on "Looking up…"; **`.htaccess` caching rules** (phones mixed old and new scripts after an upload) and `?v=2` on scripts; footer credits moved to the References page; entries kept across About/References visits; **brighter theme**; setup bar fits phones and tablets; `tools/weather_backfill_run.ps1` fix (a hex constant read as negative in PowerShell 5.1); 79 tests |

## 5. Key findings worth remembering

- **Fish data (MidFish):** 60.3M fish records, 1937–2023, 7,825 lakes matched to LAGOS.
  - Michigan has no muskie in it.
  - Minnesota "chinook" records are miscoded.
  - Wisconsin 2009 age-study rows are duplicates.
  - Catch rates follow MidFish's own filtering rules (github.com/linkx168/CASC_Fish_Climate).
- **Lake Geneva walleye:** one 36.0 in record (2015) is a data error. Real big fish run
  29–31 in at 10–14.5 lb; walleye are capped at 34 in.
- **Night bites:** angler literature supports a real summer and early-fall muskie night bite
  on clear, busy lakes; one tracking study disagrees.
  - Muskie: summer 1.35, early fall 1.25, default 0.9.
  - Every night bite is much stronger in clear water.
- **Fronts:** the science finds little direct pressure effect (light and temperature
  matter more). Anglers are unanimous that fronts hurt. Model the whole front package.
  Numbers are in `reference_only/research/research-weather-fronts.md`.
- **All lakes (v1.12):** the RESERVOIR GeoPackage holds outlines for all 479,950 LAGOS
  lakes. Adding every named lake of 10 acres or more, and every fish-survey lake, took the
  tiles from 23,533 to 63,459 lakes and 15.5 to 24.7 MB (16.9 MB gzipped; largest tile
  232 KB, 160 KB gzipped). MidFish lakes a pin can match: 5,812 → all 7,825. Some added
  names are tailings basins, waste ponds and numbered reservoirs (kept, the user's call). Details in `PROJECT_NOTES.md` §4.
- **Licenses:** all four LAGOS modules are CC BY 4.0; MidFish is CC0. Minnesota DNR data
  allows summaries only, so ask before commercial use.

## 6. Rating calibration (v1.13, released 2026-10-07) and what's next

The rating was far too generous at the top (v1.11: muskie 55 days a year at 8+, 23 at 10
on 151 lakes, 2022-2024) and is being reworked against targets agreed with the user, with a
simulation over many lakes. Everything: `docs/plans/RATING_CALIBRATION_SIM.md`; results in
`docs/calibration/` (committed) and `build/sim/runs/` (this machine only; never delete
`build/sim/wx_*.json`, the cached weather).

- **Targets** (open-water days per year, one lake, one species): 10: 1-3 (more in a great
  year); 9.5-9.9: 3-6; 9-9.5: 8-12; 8-9: 15-25; ½★ a few; 1★ about 5-10; 0★ only hard
  stops. Anchors: perfect timing with ordinary weather about 7.75; with the best season
  about 8.4. A 10 needs nearly everything: front, twilight, minor, good moon.
- **Done so far (draft1, draft2):**
  - Boosts tempered by rank, penalties in full; top compression above 5; smaller season
    boost; setting for raising cold-water lows (`SEASON_LOW_SHARE`).
  - Hard stops score 0 (no stars), and lethal surface water isn't a hard stop where the
    lake has cool deep water (`Turnover.coolRefuge`).
  - Water temperature estimate from air temperatures (`js/watertemp.js`; hot-climate
    ceiling), used by the simulation; **not yet shown or used in the app** (needs a
    longer weather fetch). Spring phases only move forward (fixes "Spawn" in July).
  - **Moon (draft2, from `reference_only/research/research-moon*.md`):** the timing score
    is sunrise/sunset + period + moon phase; only the phase is scaled by
    `lunar.sensitivity`, so every species reaches the full range; minors 1.0, majors 0.9
    (muskie 0.8); muskie windows 30 min before moonrise / after moonset (Bucher); dawn and
    dusk count on their own; moonlight only while the moon is up (positive for muskie,
    walleye, bass; negative for trout, catfish; no next-day penalty); largemouth new = full,
    largemouth spawn moon, redear new-moon window.
- **draft3 (from the draft2-fit dump, 71 lakes; report `docs/calibration/draft2-fit.md`):**
  - Rating curve fitted to the targets (`CURVE_KNOTS`, `tools/rating_fit.mjs --calibrate`),
    boosts tempered 1/0.9/0.8/0.7, season boost share 0.2, season lows count 60%.
  - Moon sensitivity raised (the moon always matters): pike 0.8, crappie 0.8, bluegill and
    catfish 0.7, perch and trout 0.6, every other species at least 0.6. Low values had
    handed their spare share to twilight and periods, over-rating pike/perch/bluegill/catfish.
  - Muskie pre-spawn 1.1 (active; southern early-spring fishing) and winter 0.65; smallmouth
    winter 0.7 (bite to ~43°F).
  - Water estimate hot-climate slope 0.3 (desert lakes were 90-94°F); south of 32°N the
    season turns "warming" in January (Florida pre-spawn); Lake Mead's real depth in the
    lake lists (LAGOS says 64 ft).
  - Checked and fine: bluegill "Spawn" in July (repeat spawns), fall-spawning trout
    "Pre-spawn" in fall.
- **Muskie pre-spawn research done** (`reference_only/research/research-muskie-prespawn.md`):
  keep pre-spawn 1.1 (about 0.6 would suit closed northern lakes below 45°F); southern
  reservoirs can read "Spawn" weeks early (consider a date gate for spawn phases); closed
  seasons should come from per-jurisdiction rules (data ready in `muskie-seasons.json`), not
  phases; little or no moon weighting in the winter, pre-spawn and spawn phases. Not applied yet.
- **Research methods:** `docs/plans/RESEARCH_METHODS.md` (from a research chat): how to stay
  under the session web-search cap. Every research chat also adds its sources and datasets to
  `reference_only/research/source-inventory/RESOURCE_COUNTS.md` (marketing counts; 1,084
  unique sources as of 2026-10-05) by running `inventory.py` there.
- **draft4 (research applied, 2026-10-06; tested on the draft2-fit dump with `rating_fit.mjs`):**
  - **Phase activity** from `research-phase-activity-{warm,cool}.md` (creel, tournaments,
    bioenergetics): early fall down for most species (bass, panfish, walleye, pike ~0.9-1.05);
    spring reordered for bass and panfish (spawn/post-spawn up, cold pre-spawn down); perch,
    sauger, burbot fall/winter and muskie late fall kept; **muskie early fall 1.25 -> 0.9**
    (Escanaba 0.72, Ohio 0.78, Cave Run 0.63 vs summer; guides disagree; the user's call).
  - **Bands:** smallmouth "Deep winter" 32-40°F (0.5) + Winter 40-45 (0.8); muskie pre-spawn
    39-50, spawn 49-56, post-spawn 56-65, early fall 58-72, late fall 45-58 (1.3), new "Cold
    water" 39-45 cooling (1.05); striper and white bass post-spawn to 80°F; rainbow and brook
    trout summer from 62 / 64°F.
  - **Wind** (`research-wind.md`): in-range bonus ×1.05 (was ×1.15, on nearly every hour), calm
    neutral except `wind.calmPenalty` (pike, rainbow and brown trout, rock bass), no cliff above
    the range, no wind effect under the ice, new per-species ranges (muskie 5-20 mph).
  - **Moon** (`research-moon-remaining.md`): stripers and hybrids sensitivity 0.6, moonlit nights
    off for stripers, hybrids and white bass; burbot new 1.0 / full 0.7, moonlight -0.2.
  - **Spawn gates:** 29-37°N no spawn phase before Feb 15 (pike Feb 20, muskie Mar 15:
    `spawnNotBefore`); Florida (below 29°N) turns "warming" on Dec 1.
  - **Curve refitted with the anchor free:** perfect timing in ordinary weather ≈ 9.1 (the
    user's call), since honest ordinary conditions make perfect timing itself rare. Best fit
    by far (distance 0.19 vs 0.42).
  - Redear added to 14 more southern sim lakes (21 total).
  - Not applied (optional in the reports): largemouth/catfish/bluegill pre-spawn splits, early
    winter vs late ice split, perch pre-spawn from 33°F, walleye southern spawn band, burbot
    staging, lake-size wind cap (needs a refit), light-gated wind bonus.
- **Round 3 done** (`docs/calibration/draft4-all.md`, ~175 lakes): main species in or near the
  target ranges; rough fish, flatheads and rock bass have many ½★/1★ days (dormant winters);
  October still 31% of top days; Lake Mead hard stops came from its TSI 62 (now: lakes 150+ ft
  deep keep a cool refuge).
- **draft5 batch (2026-10-07):** muskie early fall 1.05, late fall 1.15, cold water 0.95, "Hot
  summer" 80-86°F 0.85, trophy notes on late fall and cold water; pre-spawn splits (largemouth
  Early pre-spawn 45-55 at 0.8 / Pre-spawn 55-60 at 1.0; channel cat Early spring 45-58 at 0.75 /
  Pre-spawn 58-72 at 1.1; bluegill 50-58 at 0.7 / 58-65 at 0.9); walleye First ice (cooling, 0.75)
  vs Late ice (warming, 0.55); perch Pre-spawn from 33°F (late ice); burbot Pre-spawn staging
  39-45 cooling (1.2); early fall tops trimmed to 72°F with Summer from 72°F (largemouth,
  crappies, bluegill, channel cat); General winter 32-42; lake trout summer from 62; small band
  fixes (white bass, hybrid, flathead, blue cat, rock bass); walleye spawn to 55°F south of 37°N
  (`tempMaxFSouth`). Code: turnover temperature by depth (deep northern lakes 3-4°F colder, full
  from 46°N), deep lakes keep a cool refuge, water estimate's sun bonus fades after midsummer and
  deep lakes cool more slowly, wind capped by lake area (and in cold water), in-range wind bonus
  only in daylight and not during the spawn, `rating_fit.mjs` streams big dumps.
  Confirming run `draft5-all` (all lakes, with the dump) started 2026-10-07; then refit the curve.
- **Next:**
  1. **draft5-all done** (2026-10-07; `docs/calibration/draft5-all.md`): check ok, curve refitted
     (`CURVE_KNOTS`, loss 0.23, perfect timing in ordinary weather ~9.3); hard stops gone; October
     12-17% of 8+ days; main species in range. Open: smallmouth (few 10s, many low days), pike (few
     10s), muskie 1★ 13.9, dormant-winter species (flathead, carp, buffalo, drum, bullheads, rock
     bass) with many low days (realistic? the user's call). The fit tool needs
     `node --max-old-space-size=14000` for full-run dumps.
     **The user's calls on these (2026-10-07):**
     - **Smallmouth:** fine for now; the low days may depend on the lake. Revisit with the DNR
       creel data.
     - **Pike: done (draft6).** Its new/full moon weights were 0.8 on top of sensitivity 0.8,
       capping its timing at 9.5; now 1.0/1.0 (Kuparinen: both phases alike). Pike now 1.2 / 5.6 /
       11.3 / 22.3, all in target.
     - **Muskie 1★:** about right for now (depends on the water).
     - **Dormant-winter species:** fine for now; more research later.
     - **Lake trout and stripers: toned down a little (draft6), the rest left for research.**
       Trout (lake, brown, brook) no longer get the general ×1.10 after turnover (their boost is
       the spawn at turnover); the striper breakout ×1.15 fades out 6-12°F below the turnover
       temperature instead of lasting all winter. Lake trout 9.5s 10.2 → 9.1; stripers barely
       moved. Their extra top days come from year-round open water in the south (more days per
       year) and the 0.6 moon-sensitivity floor (timing near its top on more days); same for
       white bass and hybrids. Ideas not taken: per-species curves; southern targets per 230
       open days.
     - **Night vs dawn/dusk (draft6-draft7, the user's call):** the dark just before sunrise and
       after sunset is part of the dawn/dusk bite, so it isn't counted again as night. The night
       factor now counts by darkness × (1 − dawn/dusk credit); darkness by sun height (civil to
       5%, nautical 50%, astronomical 100%); moonlight scales by darkness. Hourly labels "Before
       dawn" / "After dusk". Side effect: channel and flathead catfish lost their 10s (they came
       from dusk credit + full night bonus stacking); still 9.5 2.5, 9 10-12, 8 19 (channel).
     - **Night as prime time (draft8-draft9, the user's call; no new factor, the night value
       moved):** for night feeders (night value above 1) the night counts in the timing's
       sunrise/sunset part, (night − 1) / 0.5 of a dusk × darkness, the higher of that and the
       dawn/dusk credit (never both); the night multiplier is gone for them (penalties for
       daytime feeders stay multipliers). `light.nightNeedsClearWater: false` (catfish,
       bullheads, burbot) skips the clarity scaling; the overcast-day scaling stays (the user: a
       sunny day warms even dark water). Majors +0.1 (0.8 → 0.9) for muskie (Bucher; back to 0.8
       if it looks high), walleye, channel and flathead catfish, bullheads: lifts quiet days
       (muskie 1★ 13.9 → 12.2, flathead 1★ 28 → 22). Channel catfish still have no 10s: their
       nights now reach about 8, and at dusk their conditions top out around ×1.12 (pressure
       sensitivity 0.15, little else responds) where a 10 needs about ×1.2. Ideas for later:
       rain/rising water as a catfish trigger (`docs/plans/RAIN_INFLOW.md`), creel data.
     - **Catfish (draft10-draft11):** pressure sensitivity 0.4 tried for channel, blue and
       flathead (the research: pre-front falling barometer is a classic catfish window,
       post-front tough). Kept for blue (now 1.7 / 5.0 / 10.6 / 22.2, lows unchanged); back to
       0.15 for channel and flathead (more low days, few more 10s). New species field
       `ratingStretch` (spreads raw above 7, lower days unchanged; the user didn't want low
       days lowered): channel catfish 1.06 → 0.2 / 4.8 / 11.4 / 19.7. Its best days are many
       similar dusks, so more stretch fills 9.5-9.9 long before 10s (1.12: 0.8 / 8.2). Flathead
       left (7 lakes; dormant winter). Distance from targets 0.185.
     - **Runs:** `draft6-all` (pike, trout/striper, first night fade), `draft7-all` (night ramp),
       `draft8-all` (night in the timing, majors), `draft9-all` (nightNeedsClearWater), `draft11-all` (catfish): distance
       from targets 0.223 → 0.185, no refit needed (`docs/calibration/draft7-all.md`). Full run
       ~3 min with the cache.
  2. (Done in draft5: the "optional" items.)
  3. **Muskie fall research done** (`reference_only/research/research-muskie-fall.md`, parts in
     `muskie-fall-parts/`). **Decided with the user (2026-10-07) for the post-round-3 batch:**
     early fall 0.9 -> **1.05** (WDNR September 0.97-1.17x summer on ~88 waters; Escanaba's dip was
     one lake); late fall 45-58 1.3 -> **1.15**; cold water 39-45 cooling 1.05 -> **0.95**; turnover
     phase 1.0 kept (the turnover model carries the October dip). The report's late fall 1.3 / cold
     water 1.2 rested on Escanaba (one small lake), self-selected diaries and an angler log that
     over-represents successful trips, with dedicated late-season anglers inflating catch per hour;
     the Potomac creel and Ohio December sit at 0.85-1.05 and no expert claims more bites than
     summer. Trophy note: "Late fall and the last open water (water in the 40s) are the best
     big-fish window; bites are no more frequent than summer, and often fewer." Also: deep
     northern lakes turn over later and colder (44-48°F, early November) than the app's window,
     shallow lakes in September (57-68°F): set the turnover temperature by depth; the water
     estimate runs 2-6°F warm in September and reaches 39°F 1-2 weeks early in deep lakes; add a
     muskie trophy note (late fall is the big-fish window). Proposed for the post-round-3 batch.
     Later the user plans to request creel data from state DNRs.
  4. ~~Update `docs/HOW_THE_RATING_WORKS.md` and release v1.13~~ **Done 2026-10-07** (the
     explainer is current, with a worked example; About page checked).
  5. ~~**Trip planner**~~ **Done (v1.14, 2026-10-08; details in §3):** built to the design in
     `docs/plans/TRIP_PLANNER.md`, plus Saved Trips (`solunar.trips.v1`) and a default range of
     the Full Moon window (the user's call: trips are usually planned around it). Not built:
     comparing lakes, sharing plans.
  6. ~~**UI fixes the user asked for (2026-10-07)**~~ **Done (2026-10-07,
     `docs/plans/UI_FIXES.md`):** the location picker is a dialog (full screen on phones) with
     Done / Cancel, picks apply only on Done, the water temp is kept on the same lake and
     called out after every pick, typed readings apply on leaving the field (✓ / ✕), estimate
     notes on the My Log fields and "?" on the Lake tab, "MISSION DATE" is back. Details in §3.
     Decided with the user: Done/Cancel wording; nothing on the page updates until Done;
     clicking out of a field applies it; the same-lake rule covers the water temp only.
     Follow-ups (same day): default lake Geneva Lake with a quiet "no GPS" note, a "Tap DONE"
     hint, coordinates under the location button (typed or pasted as a pair), species starts on
     "Pick a species…" and is called out with the water temp (each calls out the other when
     empty), shorter notes, "Timing" tab renamed "Solunar". Problem 3 (6c) done.
  6c. ~~**"Lake Geneva" vs "Geneva Lake"**~~ **Done (2026-10-07):** `data/lake_names.json` +
     `js/geocode.js` (see §3, "Lake names"). **The request (user, 2026-10-07):** the lake is **Geneva Lake**; Lake
     Geneva is the city on its northeast shore (Geneva Township next to it). People and some DNR
     reports use both names for the lake; LAGOS-US (id 4394) says "Lake Geneva". Show "Geneva
     Lake" with a note when it is picked, and make a search for "Lake Geneva, WI" find the lake.
     Handed to the UI session: `docs/plans/UI_FIXES.md`, Problem 3 (`data/lake_names.json` aliases).
  6b. ~~Faster simulation runs~~ **Done 2026-10-07:** `tools/rating_sim.mjs` runs lakes in worker
     threads (`--jobs N`, default CPU threads − 2), caches each lake's Solunar.computeDay days in
     `build/sim/solunar/` (keyed by a hash of solunar.js, timezone.js and Astronomy Engine) and
     remembers sun height and moonlight per time across species. Output byte-identical to the old
     tool (6 lakes, with dump). 6 lakes: 4 min 11 s → 33 s (first run), 9 s (cached). A full run
     (~178 lakes) should take about 15 minutes the first time, about 5 after.
  7. Later: connect the water-temperature estimate in the app (user said wait until calibration
     is done; needs a few months of daily air temperatures, one archive request); weather story
     (fronts, `docs/plans/WEATHER_STORY_PLAN.md`); tooltips/glossary in the app.
- **User decisions made:** the moon always matters (minors slightly above majors,
  especially muskie); cold open-water days raised a bit; thunderstorms are a bold warning
  only ("Don't become a Darwinian statistic!"), no score drop; per-species pressure effect
  likely relates to swim-bladder type (use as a check when setting front sensitivity).

### Still open
1. **Weather story (step 4):** front sensitivity values (table 1d) and scope. See
   `docs/plans/WEATHER_STORY_PLAN.md`. Thunderstorms decided (warning only).
2. ~~**Readable font**~~: applied with the v1.13 layout.
3. **Bucher ideas not used yet** (low confidence): wider windows at new moon, shorter and
   stronger at full moon; "moon down beats moon up" (contradicted by the muskie catch data).

## 7. What's next (in rough order)

1. ~~**Trip planner**~~ (done in v1.14; `docs/plans/TRIP_PLANNER.md`) and the lake-name aliases
   (`docs/plans/UI_FIXES.md` Problem 3).
1b. **Show the estimated water temperature in the app** (now that calibration is done; needs a
   few months of daily air temperatures, one archive request).
1c. **Open rating items** (`docs/calibration/draft5-all.md`; the user's calls in §6, item 1):
   pike fixed and lake trout/stripers toned down (draft6); **later, with more research or state
   DNR creel data** (the user plans to request it: catch per hour by month or water temperature,
   with effort): smallmouth low days, muskie 1★, dormant-winter species, lake trout and striper
   top days, catfish 10s (lost with the night/dawn hand-off, draft7).
1d. ~~Faster simulation runs~~ (done, §6 item 6b).
2. **Weather history and outlook** (fronts, streaks, cold snaps, rain, persistent wind,
   forecast confidence): `docs/plans/WEATHER_STORY_PLAN.md`.
2b. **Rain, rising water and inflows** (the user's idea, 2026-10-07): rain over the past few
   days at the lake and around it means running inflows (a catfish trigger; muddy water slows
   sight feeders). Notes, approach and research questions: `docs/plans/RAIN_INFLOW.md`.
   Research first, then build.
2c. **Add gar to the species list** (the user, 2026-10-07): the gar family as separate
   species where they differ: longnose, shortnose, spotted, alligator and Florida gar (check
   which ones the lake fish surveys in `data/fish/` record, and their app ids). Research first
   (a brief per `docs/plans/RESEARCH_METHODS.md`, like `research-new-species.md`): ranges,
   seasonal phases and water temperatures, spawn timing, day/night and low-light behavior,
   moon, pressure, wind, oxygen (gar gulp air, so low oxygen barely limits them), where to
   look, and bowfishing vs. rod-and-reel notes. Then add them to `data/species.json` (group:
   Rough fish, after burbot) and run the simulation.
3. ~~**All lakes**~~ (done in v1.12; `docs/plans/ALL_LAKES_BUILD.md`). Open choices:
   unnamed lakes ≥ 10 acres (`--include all10`). Decided: keep tailings/waste ponds; no
   Git LFS (repo ~35 MB; GitHub recommends under 1 GB, and Pages can't serve LFS files).
4. ~~**Readable font**, About and References pages~~ (done in v1.13).
5. **Tooltips/glossary:** a tappable ⓘ for TSI, thermocline, turnover, catch rate,
   percentile, major/minor.
6. ~~Trip planner~~ (see 1).
7. **Newer Minnesota surveys:** LakeFinder JSON (2023+), summaries only.
8. **Other:**
   - Great Lakes layer (GLAHF)
   - sub-basin names (MN DNR polygons)
   - Wikidata names and links
   - optional AI lake intel (needs a backend)
   - hosting with accounts and sync of spots and logs
9. **Smaller ideas:**
   - scale the night bonus by moon brightness on new-moon nights?
   - a per-lake "boat traffic" toggle?
   - Esri key for production maps

## 8. Known issues and limits

- **MidFish age:** data ends in 2023 (MN 2022, MI 2019); some catch rates are old (years are
  shown with each).
- **Pins outside the lake tiles** (unnamed lakes, lakes under 10 acres): OpenStreetMap
  naming (can be wrong), and the 2-mile water-sample search can mix lakes.
- **Vermilion depth:** LAGOS says 44 ft, which looks low; use the max-depth override.
- **Thermocline:** the month factor is a smooth curve; it doesn't use the actual year's
  weather.
- **Fish data size:** `data/fish/` is 14 MB in 152 tiles; the largest tile is ~777 KB raw
  (~114 KB gzipped).
- **Saved spots:** stored only in this browser (localStorage); no sync.
- **Values to double-check** (flagged as uncertain in the research):
  - sauger spawning temperature (sources range 39–58°F)
  - cisco spawning temperature (38–45°F)
  - the buffalo spawn note cites Minnesota's proposed bowfishing limits (2027): recheck
    before release
  - low-confidence night values: brook trout, buffalo, green sunfish
  - walleye summer night 1.4 suits clear lakes; the clarity scaling now handles stained
    lakes

## 9. Where things are

| What | Where |
|---|---|
| App code | `index.html`, `about.html`, `references.html`, `style.css`, `js/*.js` (`app.js` wiring and the shared day rating `rateDay()`; `scoring.js` rating; `trip.js` Trip Planner; `solunar.js`, `weather.js` (incl. your weather and `fetchRange`), `watertemp.js` (estimate), `lake.js`, `lakedb.js`, `fishdb.js`, `turnover.js`, `species.js`, `spots.js`, `bitechart.js`, `map.js`, `geocode.js` (place search and names, lake-name aliases), `timezone.js`, `references.js`) |
| Server config | `.htaccess` (caching rules; deployed by `tools/deploy.ps1`) |
| Species settings | `data/species.json` (guide `data/README.md`); spreadsheets in `docs/tables/` |
| Lake name aliases | `data/lake_names.json` (by LAGOS id: shown name, other names for search, state, a point, a note); edit by hand |
| Lake tiles | `data/lakes/` (built by `tools/build_lakes.py` from LAGOS-US; `--include` picks the lakes, default `named10`) |
| Fish survey tiles | `data/fish/` (built by `tools/build_fish.py` + `tools/fish_species_map.json` from MidFish) |
| Tools | `tools/build_lakes.py`, `tools/build_fish.py`, `tools/export_tables.py`, `tools/species_json.py`, `tools/read_filegdb.py`, `tools/build_references.py`, `tools/rating_sim.mjs` + `tools/rating_fit.mjs` (calibration; lake lists `tools/rating_sim_lakes*.json`), `tools/weather_backfill.mjs` (slow archive download 2000-2025) + `tools/weather_backfill_run.ps1` (runs it from the SolunarWeatherBackfill scheduled task and keeps Windows awake meanwhile), `tools/deploy.ps1` (SSH deploy; config `tools/deploy.config.ps1` is git-ignored) |
| Calibration | `docs/calibration/*.md` (one report per run), `build/sim/runs/<label>/` (this machine only; never delete `build/sim/wx_*.json`), `build/sim/RUNS.md` |
| References page data | `data/references.json`, built by `tools/build_references.py` from `reference_only/research/source-inventory/sources.csv`; rerun after new research (run `inventory.py` in `reference_only/research/source-inventory/` first) |
| Tests | `tests/*.test.mjs`, `tests/load.mjs` (`npm test`) |
| Explainer | `docs/HOW_THE_RATING_WORKS.md` |
| Running record | `docs/PROJECT_NOTES.md` |
| Plans | `docs/plans/WEATHER_STORY_PLAN.md`, `docs/plans/ALL_LAKES_BUILD.md` (done), `docs/plans/RATING_CALIBRATION_SIM.md`, `docs/plans/RESEARCH_METHODS.md` (how research chats work and record what they used), `docs/plans/RESEARCH_*.md` (briefs, done), `docs/plans/REFERENCES_BUILD.md` (done), `docs/plans/WEATHER_BACKFILL.md`, `docs/plans/RAIN_INFLOW.md`, `docs/plans/UI_FIXES.md` (done), `docs/plans/TRIP_PLANNER.md` (done) |
| Downloads | `reference_only/` (git-ignored): LAGOS-US modules (DEPTH edi.1043.1, LOCUS edi.854.1 and the full package, LIMNO edi.1439.5, RESERVOIR edi.1016.2), MGLP crosswalks (`.gdb` + CSV), MidFish (`midfish/`) |
| Research | `reference_only/research/`: `research-{bass,catfish,panfish,percids-esocids,trout,turnover}.md` (seasonal patterns), `research-new-species.md`, `research-state-fish-data.md` (state agency data and terms), `research-night-feeding.md` + `research-night-angler-pass.md` (night values), `research-weather-fronts.md` (step 4), `research-moon.md` + `research-moon-followup-{A,B}.md` (moon effects by species, with tournament, TrophyCatch, Escanaba, Oneida and Michigan reanalyses; data and scripts in `moon-*` folders), `research-muskie-prespawn.md` (pre-spawn behaviour and spring season rules for 37 states and provinces; parts and `muskie-seasons.json` in `muskie-prespawn-parts/`), `source-inventory/` (`RESOURCE_COUNTS.md` marketing counts, `inventory.py`, `sources.csv`), `midfish-exploration.txt` |
