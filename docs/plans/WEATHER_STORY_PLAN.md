# Plan: weather history and outlook ("weather story")

Status: **researched, approved in principle, not built.** Waiting on the user's answers to
the three questions at the end. Research with sources and every proposed number:
`reference_only/research/research-weather-fronts.md` (git-ignored; tables 1a–1i).

## Why

The rating looks at each hour's weather almost in isolation: the 3-hour pressure change,
that hour's wind, cloud × sun height, and heavy rain that hour. It can't see "a cold front
came through yesterday, today is bluebird with a NW wind", the pre-front bite building over
the afternoon, a spring cold snap, rain over the last two days, or wind that has blown into
one shore all day. Anglers treat weather as the great overrider; this adds that context.

## What to build

1. **Weather data** (`js/weather.js`): fetch from 3 days before to 1 day after the date in
   the same single request. Add `dewpoint_2m` and `weather_code` to `HOURLY_VARS`. Keep
   the forecast/archive split as now (`sourceFor`).
2. **New module `js/weatherstory.js`** (pure functions, no DOM, testable like the others).
   It analyzes the hours once per day and returns:
   - **Fronts:** passage time, strength (weak ×0.5 / moderate ×1 / strong ×1.3) and the
     signals seen. Detection: a pressure trough followed by a rise of 0.06 inHg or more in
     6 h (or 0.10 in 12 h), plus at least 2 of these: temperature drop of 6°F or more,
     wind veering S/SW → W/NW/N, dew point drop of 5°F or more, clearing below 30% cloud
     (research table 1a).
   - **Streak:** stable (3+ days steady) or whiplash (table 1e).
   - **Cold snap / warm spell:** from the 3-day mean of daily highs (table 1f).
   - **Rain:** totals over 24 / 72 h, thunderstorm hours (codes 95, 96, 99), the hours
     before the first storm (table 1g).
   - **Persistent wind:** hours from a steady direction at 7 mph or more (table 1h).
   - **Forecast lead days and confidence weights** (table 1i).
3. **Rating** (`js/scoring.js`, inside `conditionsAt`):
   - **Front factor:** time windows from table 1b.

     | Hours from front | Multiplier |
     |---|---|
     | −36 to −24 | ×1.05 |
     | −24 to −12 | ×1.12 |
     | −12 to −2 | ×1.25 |
     | −2 to +2 | ×0.90 |
     | +2 to +12 | ×0.80 |
     | day 1 | ×0.70 |
     | day 2 | ×0.80 |
     | day 3 | ×0.92 |

     Scaled as `1 + (base − 1) × front sensitivity × k` (k from table 1c: spring shallow,
     fall cooling, clarity, deep fish).
     - **Replaces** `pressureFactor` while a front window is active, so day 1 isn't
       counted twice.
     - The penalty eases 40% from 2 h before sunset to 1 h after dark, and on hours with
       70%+ cloud.
     - Recovery moves a day ahead if highs rise 2 days in a row.
   - **Other factors:** streak, cold snap / warm spell, rain, and pre-storm, each a small
     multiplier from the tables.
   - **Thunderstorm hours:** a safety warning (question 2 below decides whether they also
     cap the score).
   - **Forecast confidence:** each weather factor's effect (`mult − 1`) is multiplied by its
     confidence weight for the lead day (pressure/fronts, precipitation, cloud each have
     their own; table 1i). Front timing is blurred ±12 h at day 3 and ±24 h at day 5.
4. **Species setting:** new `front` section in `data/species.json`:
   `"front": { "sensitivity": 0.7, "preFront": 1.3 }` with the per-species values in
   table 1d.
   - Defaults: sensitivity 0.5, preFront 1.0.
   - Add a validation rule in `js/species.js`.
   - Document it in `data/README.md`.
   - Use `tools/species_json.py` to write the file.
5. **Display:**
   - A "weather story" line in the Weather card, e.g. "Cold front passed yesterday about
     3 PM: 12°F cooler, wind NW, pressure up 0.14 in. Day 2 after the front."
   - Reasons in the rating ("Day 1 after a cold front: bluebird sky, fish tight to cover").
   - A wind tip in Where to Look ("Wind from the SW for 14 h: try the NE shorelines").
   - A note on far-out dates ("Weather is a rough guess this far out").
6. **Tests:** synthetic hourly weather for a front passing, a stable week, a spring cold
   snap, heavy rain, a thunderstorm, and far-out forecast weights.
7. **Docs:** a new section in `docs/HOW_THE_RATING_WORKS.md`; `docs/PROJECT_NOTES.md`;
   `docs/PROJECT_STATE.md`.

## Related: estimated water temperature (suggested with this work)

Without a typed water temperature the app doesn't know the season, so the Season rule is
skipped and the species' default night value is used. Entering a temperature can then
swing the score a lot (Geneva, muskie, Oct 3: 5.4 → 8.0).

Suggested fix: estimate the surface temperature when none is entered. Use the mean air
temperature over the previous ~2–4 weeks (the Open-Meteo archive, one extra request),
adjusted by lake depth and latitude. Show it as "estimated ~63°F; enter your reading for
accuracy" and use it to pick a provisional seasonal phase. The day weather fetch would
need the longer window or a second archive call.

## Questions for the user (asked, not yet answered)

1. **Front sensitivity per species:** OK as in table 1d? (muskie 0.7, walleye 0.7,
   largemouth 0.8, crappie 0.9, smallmouth 0.6, pike 0.4, catfish ~0.3, lake trout 0.1,
   burbot 0)
2. **Thunderstorms:** a warning only, or also drop that hour's score?
3. **Scope:** build everything at once, or fronts + forecast confidence + the weather story
   line first, then streaks, cold snaps, rain and wind tips?
