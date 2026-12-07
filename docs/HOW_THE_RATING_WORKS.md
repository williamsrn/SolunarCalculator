# How the rating works

This page explains, in plain terms, how Solunar Tactical turns the moon, sun, weather, water
and the target species into the day rating, the "Bite by hour" chart and the "Where to Look"
advice. It is current for **v1.14** (2026-10-14). Every number comes from the code, and the
file that holds it is named so you can find and change it.

- **Species settings** (editable, no code): `data/species.json`, with the field guide in
  `data/README.md`. For a spreadsheet view, see `docs/tables/` (made by
  `python tools/export_tables.py`).
- **Tuning numbers** (code): the constants at the top of `js/scoring.js` (the rating),
  `js/turnover.js` (turnover and thermocline) and `js/watertemp.js` (the water-temperature
  estimate).
- **How the numbers were chosen:** research reports (`reference_only/research/`, summarized in
  `docs/PROJECT_STATE.md` §5–6) and a simulation over about 178 lakes for 2022–2024
  (`docs/plans/RATING_CALIBRATION_SIM.md`, results in `docs/calibration/`).

---

## 1. The big picture

Every candidate time of the day gets a score from 1 to 10:

- the four solunar periods (moonrise, moonset, moon overhead, moon underfoot)
- dawn (sunrise)
- dusk (sunset)

The best of them is the **day rating**. Stars = score ÷ 2. The page draws them to the nearest quarter star; the star bands below (and the calibration targets) count half stars.

```
score = rating curve( timing score × conditions )      0 if a hard stop applies
```

1. **Timing score** (1–10): how good the time is by the sun and the moon (§2).
2. **Conditions** (a multiplier, ×0.4 to ×1.6): weather, light, season and water (§3).
3. **Rating curve:** turns the result into the 1–10 score, fitted so each band comes up about as
   often as agreed (§4).
4. **Hard stops:** water too warm for the species with no cool deep water to escape to, or
   oxygen far below its minimum, make the score 0 (no stars).

**What the score means:**

| Score | Meaning | How often (one lake, one species, per year of open water) |
|---|---|---|
| 10 | Nearly everything lines up | 1–3 days (more in a great year) |
| 9.5–9.9 | Excellent | 3–6 days |
| 9–9.5 | Excellent | 8–12 days |
| 8–9 | Seriously good | 15–25 days |
| ½ star (under 1.5) | Tough; a good angler can still pick off a few | a few days |
| No stars (0) | The water rules the species out | hard stops only |

---

## 2. The timing score (moon and sun)

Three parts, each from 0 to 1, weighted by `TIMING_SHARES`:

| Part | Share | What it measures |
|---|---|---|
| **Sunrise / sunset** | 40% | Full within 30 minutes of sunset, fading to none at 2 hours. Dawn counts 0.9 of dusk. The strongest timing effect in catch data, for every species |
| **Solunar period** | 25% | Inside a major (moon overhead or underfoot, about 2 h) or minor (moonrise or moonset, about 1 h) window, times the species' weight. Minors are 1.0 for every species; majors 0.7–0.9 by species (0.9 for bass, white bass, perch, white crappie, walleye, muskie, catfish and bullheads; most others 0.8). The pull fades over the hour past a window |
| **Moon phase** | 35% × the species' moon sensitivity | Closeness to the new or full moon (fading to none 5 days away), times the species' new- and full-moon weights |

`timing = 1 + 9 × (0.40 × sunrise/sunset + 0.25 × period + 0.35 × sensitivity × phase)`

- **Moon sensitivity** (`lunar.sensitivity`, at least 0.6 for every species; muskie 1.0) scales
  only the moon phase. The share a species doesn't use goes to the other two parts, so every
  species can reach a perfect 10 on timing.
- **Muskie (Joe Bucher):** windows sit 30 minutes before moonrise and 30 minutes after moonset
  (`lunar.riseSetOffsetMin`).
- **Perfect timing** is a minor at dusk on a new or full moon. With ordinary weather it rates about
  **9.3**. It's rare, so by the targets it should be a 9; good weather lifts it to 10.

---

## 3. Conditions (multipliers)

Each factor is a multiplier at that time. The reasons under the rating list them, biggest effect
first.

| Factor | Effect |
|---|---|
| **Pressure trend** (3 h) | Falling: up to +25% × the species' pressure sensitivity. Rising: up to −30%. High and steady (30.20+ inHg): −15% |
| **Wind** | In the species' ideal range: ×1.05, in daylight only and not during the spawn. Calm: neutral, except ×0.95 for pike, rainbow and brown trout, and rock bass. Above the range: falls toward ×0.8 at the species' max, ×0.7 past it. The max is capped by lake size (about 29 mph under 250 acres down to 18 mph over 60,000 acres; 5 mph lower in water under 60°F). No wind effect under the ice |
| **Light** (daytime) | Overcast helps and bright sun hurts low-light species, in proportion to the sun's height (×1 ± 0.2 × the species' low-light preference at full midday sun). A low sun is neutral (dawn and dusk already count in timing) |
| **Night bite** (after dark) | **Night feeders (night value above 1):** the night is prime time, counted in the timing's sunrise/sunset part rather than as a multiplier: (night − 1) / 0.5 of a dusk (1.25 = half, 1.4 = 80%, 1.5 = a full dusk) × how dark it is (sun height: civil twilight up to 5%, nautical 50%, astronomical 100%). The higher of that and the dawn/dusk credit counts, never both, so dusk hands off to the night and the night to dawn. Scaled down in stained water (full at 10+ ft clarity, 60% at 6 ft, 25% at 3 ft; not for catfish, bullheads and burbot, which feed by smell and touch) and after an overcast day. **Daytime feeders (below 1):** a multiplier on dark hours, phased in the same way. A moonrise or moonset window in the dark keeps its period credit |
| **Moonlight** (after dark, moon up) | Moon brightness × height × darkness (as above, without the hand-off) × clear sky × water clarity × the species' setting: helps muskie, walleye and bass; hurts trout and catfish; nothing for pike, perch and sunfish. No next-day penalty |
| **Heavy rain** (0.25+ in/hr) | ×0.85. Thunderstorms don't lower the score; they show a bold safety warning |
| **Season** | The seasonal phase's activity (§6): only 20% of a boost above 1 counts; 60% of a drop below 1 |
| **Spawn moon** | Bluegill, redear and largemouth beds peak around the full moon in the spawn phase (redear also new moon) |
| **Turnover** | From the lake model (§5): a dip while the lake turns over (worse in fertile lakes), a small boost just before and after (×1.10 after turnover while the water is above 43°F). Exceptions: trout (lake, brown, brook) get their boost at turnover itself, when they spawn shallow, and none after; stripers dip while it turns over, then get a "breakout" ×1.15 that fades out as the water cools 6–12°F below the turnover temperature |
| **Oxygen** | Near the species' minimum ×0.85, below it ×0.6, far below it a hard stop |
| **Too-warm water** | At or above the species' lethal limit: a hard stop, unless the lake has cool deep water (stratified and not too fertile, or 150+ ft deep), when it's ×0.75 ("holding deep") |

**Combining:** penalties multiply in full. Boosts are **tempered** because they often describe
the same thing (an early-fall night bite is one feed, not two): the biggest counts in full, and the
next ones at 0.9, 0.8 and 0.7 of their size (`BOOST_WEIGHTS`). The total is kept within ×0.4 to
×1.6.

**Your weather:** with "Adjust weather" on the Weather tab, your sky, rain, wind and air temperature
replace the forecast from a chosen hour (saved for that lake and date). On a day with no forecast,
the day is rated on your weather alone (pressure unknown).

---

## 4. The rating curve

`timing × conditions` (the "raw" value) goes through `CURVE_KNOTS`, straight lines between these
points:

| Raw | 3.0 | 3.5 | 4.1 | 8.8 | 9.7 | 10.3 | 11.0 | 11.3 |
|---|---|---|---|---|---|---|---|---|
| **Score** | 1 | 1.5 | 2.5 | 8 | 9 | 9.5 | 9.95 | 10 |

- **How it was fitted:** from the draft5 simulation (178 lakes, 2022–2024), so that over all lakes
  and species the bands above come up about as often as the targets.
- **Re-fitting:** after changes to the rating, run `node tools/rating_fit.mjs <run> --calibrate`
  on a new simulation dump.
- **Stretch for weakly weather-driven species** (`ratingStretch` in `data/species.json`, default
  1): before the curve, raw values above 7 (a "good" day) are spread out, raw' = 7 + (raw − 7) ×
  stretch; lower days are unchanged. Channel catfish use 1.06, so their best days can still rate
  near 10 though little of the modeled weather moves them.

---

## 4b. A worked example

**Muskie, Geneva Lake, a July evening.**
- **Timing:** the moonset window is centered at 7:50 PM, 30 minutes before the 8:20 PM sunset, one
  day after the new moon.
- **Weather:** 74°F water, pressure falling 0.04 in over 3 hours, wind 12 mph, a clear sky.

1. **Timing:**
   - sunrise/sunset 1.0 (within 30 minutes of sunset)
   - period 1.0 (a minor, weight 1.0)
   - moon phase 0.905 (one day from new; muskie sensitivity 1.0)

   `1 + 9 × (0.40 + 0.25 + 0.35 × 0.905)` = **9.70**.
2. **Conditions:**
   - Pressure falling: ×(1 + 0.25 × 0.5 × 0.04/0.06) = ×1.083. Muskie pressure sensitivity is 0.5.
   - Wind 12 mph, in muskie's 5–20 range, sun still up: ×1.05.
   - Clear sky with the sun about 4° high: ×0.988.
   - Summer phase (activity 1.0): no effect.

   Tempered: 0.988 × 1.083 × 1.05^0.9 = **×1.118**.
3. **Raw:** 9.70 × 1.118 = 10.85. On the curve that's 9.5 + 0.45 × (10.85 − 10.28) / 0.70 =
   **9.9**, which shows as 5 stars.

**What changes it:**

| Change | Raw | Score |
|---|---|---|
| Steady pressure instead of falling | 9.70 × 1.037 = 10.06 | **9.3** |
| A quarter moon instead (phase 0; timing 6.85, conditions as above) | 7.66 | **6.6** |

---

## 5. The lake model (turnover, layers, oxygen)

`js/turnover.js` and `js/lake.js`, from the lake data (LAGOS-US) and your entries.

- **Trophic state:** Carlson TSI from summer clarity, chlorophyll and phosphorus.
  Oligotrophic below 40, mesotrophic 40–50, eutrophic 50–70, hypereutrophic 70+; "near X"
  within 3 points of a boundary.
- **Does the lake stratify?** Lathrop–Lillie ratio from max depth and area (above 3.8:
  stratifies; above 3.0: on and off; otherwise it mixes). With depth only: 30+ ft
  stratifies, 16–30 ft on and off. Unknown depth: a likelihood from the TSI.
- **Season:** water cooling from Aug 1 (Aug 15 south of 36°N) through January (through December
  south of 32°N; Florida, below 29°N, warming from December 1), warming the rest of the year;
  two or more logged surface temperatures 2°F apart override it.
- **Fall turnover temperature:** about 53°F at 43°N, ±0.5°F per degree of latitude, adjusted for
  depth: shallow stratified lakes turn warmer (up to +6°F at 20 ft), deep lakes colder (down to
  −4°F at 100+ ft, fully from 46°N north, a quarter of that at 43°N), so deep northern lakes turn
  in early November at about 44–48°F. "Turnover likely" within ±3°F of it. Your own value or a
  depth reading (surface and bottom within 3°F = mixed) overrides it.
- **Cool refuge:** a stratified lake that isn't too fertile (TSI under 55), or any lake 150+ ft
  deep, keeps cool water with oxygen below the thermocline, so too-warm surface water is
  ×0.75 instead of a hard stop.
- **Thermocline:** your entry, else a depth reading, else an estimate from the lake's size,
  scaled by time of year (about half the late-summer depth in May, 1.3× by mid-October).
- **Oxygen estimate:** saturation for the water temperature and elevation, times a share
  that falls as the lake gets more fertile, with a day–night swing (lowest about 5 AM).

---

## 6. Seasonal phases ("Where to Look")

Each species has 7–11 seasonal phases (Winter, Pre-spawn, Spawn, Summer, Early fall,
turnover, Late fall…), each with a water-temperature band and a direction (warming,
cooling or any). The app picks the phase whose band holds the surface temperature for the
current season; a phase tied to the season beats an "any" phase; outside every band it
takes the nearest. When the lake model says turnover, the species' turnover phase is used.

- **Spring only moves forward:** once the water has been warmer than a spring phase's band
  this season, that phase is over (a cool July day isn't the spawn again).
- **Southern date gate:** between 29°N and 37°N there's no spawn phase before February 15
  (pike February 20, muskie March 15), so a winter warm spell doesn't read as the spawn.
- **Activity values** (the Season multiplier) describe catch rate, not fish size, relative to
  a typical summer day for that species. They come from creel surveys, tournaments,
  bioenergetics and telemetry (`research-phase-activity-*.md`, `research-muskie-fall.md`).
  Examples, muskie: pre-spawn 1.1, spawn 0.6, early summer 1.15, summer 1.0 (0.85 above 80°F),
  early fall 1.05, late fall 1.15, cold water 0.95, under ice 0.65. Trophy notes carry the
  big-fish story (late fall and the last open water for muskie).

The phase supplies the depth, where, when and mood text, the Season multiplier
(`activity`), the night value (`night`), big-fish and regulation notes, and forage tips.
Below it, "Today's conditions" lists the species' tips that match today (sun, wind,
pressure, rain, a night best period, clarity, a fertile lake in summer). Fish survey data
adds forage tips for the cisco, shad, smelt or alewife in the lake, and a warning if the
target species was never recorded there.

---

## 7. The "Bite by hour" chart

Each clock hour is scored like a period, sampled at its middle:

- **The same math as the periods,** at the middle of the hour: its closeness to sunrise or
  sunset, any period it's in (fading over the hour past a window), and the day's moon phase.
- **Conditions:** each hour uses its own weather, sun height, oxygen, night and moonlight rules.

"Best hours" are runs of hours within 10% of the day's best hour and at least GOOD (5),
up to three.

---

## 8. Fish survey data ("Fish in this lake")

Built by `tools/build_fish.py` from MidFish (USGS 2026, state surveys 1937–2023, MN, WI, MI,
IA, IL, IN, SD). Shown, not scored: it doesn't change the rating.

- **Catch rate:** fish per net night (or per hour of electrofishing), from surveys that
  counted that species, the median of the lake's last 3 survey years. It is compared with
  the state's other lakes that have the species and were surveyed the same way:
  - **High:** 75th percentile or more.
  - **Low:** 25th or less.
  - **Typical:** in between.

  Muskie use spring netting aimed at muskie when a lake has it.
- **Sizes:** from the last 10 years measured. The typical size is the median of fish at
  least "stock" length. The size shares use the standard fisheries length categories (for
  muskie: quality 30 in, preferred 38 in, memorable 42 in, trophy 50 in).

---

## 9. Not in the rating yet

- **Weather history and outlook:** fronts passing in the last day or two, the bite before
  a front, stable vs. changing weather, cold snaps, rain over the last 1–3 days, wind that
  has blown from one side for hours, and how reliable a forecast is for far-out dates
  (`docs/plans/WEATHER_STORY_PLAN.md`).
- **Estimated water temperature in the app:** `js/watertemp.js` estimates it from recent air
  temperatures (used by the simulation); the app still needs your reading.
- **Boat traffic, water level and current:** no data source.

---

## 10. Where each piece lives

| What | File |
|---|---|
| Moon and sun times, periods, twilight, sun height | `js/solunar.js` |
| The rating (sections 1–4 and 7) | `js/scoring.js` |
| Turnover, layers, thermocline | `js/turnover.js` |
| Trophic state, oxygen estimate, water samples | `js/lake.js` |
| Seasonal phase choice, species file loading and checks | `js/species.js` |
| Weather download, pressure trend, your weather adjustment | `js/weather.js` |
| Water-temperature estimate | `js/watertemp.js` |
| Simulation and curve fitting | `tools/rating_sim.mjs`, `tools/rating_fit.mjs` |
| Fish survey data and its wording | `js/fishdb.js` |
| Page wiring and display | `js/app.js` |
| Species settings | `data/species.json` (guide: `data/README.md`) |
| Spreadsheet view of the species settings and lake fish data | `docs/tables/` (`tools/export_tables.py`) |
