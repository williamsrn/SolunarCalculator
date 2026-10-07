# Handoff: trip planner

**For the UI session**, after `docs/plans/UI_FIXES.md`. Read this file, then `docs/PROJECT_STATE.md`
§1–3 (§3 describes the current layout) and `docs/HOW_THE_RATING_WORKS.md` §1–4.

**Rules:**
- The user commits. Stage with `git add -A` and give a commit message; don't commit.
- Discuss the approach, or show a quick mockup, before building.
- **Files you can change:**
  - `index.html`, `style.css`, `js/app.js`, `js/map.js`
  - a new `js/trip.js`, if it helps
  - `js/weather.js` for one new function only (below)
- **Don't change the rating:** `js/scoring.js`, `js/species.js`, `js/turnover.js`,
  `js/watertemp.js`, `data/species.json` and `tools/` are owned by the calibration work. Use them;
  don't edit them.

## What the user wants (agreed design)

- **Where it lives:** a sixth tab, **"Trip Planner"**, after My Log. It uses the setup bar's lake
  and species, and changing either updates the plan. Buttons labeled **"Plan a trip"** go
  straight to the tab, with no dialog:
  - next to the rating's best time (in the hero)
  - next to "Save spot" (in the location picker)
- **Inputs:** a start date and an end date (default: today plus 7 days; maximum about a month).
- **One row per day:**
  - the rating and stars
  - the best time, and the best hours (as in the "Bite by hour" chart)
  - the moon phase
  - a one-line weather summary: high/low, wind and direction, sky or rain, pressure trend
- **Each row is marked:**
  - **Forecast:** up to about 15 days ahead (Open-Meteo forecast)
  - **Outlook:** beyond the forecast. Moon, sun and season only, styled differently (muted,
    labeled "Outlook: no forecast yet")
  - **Past:** archive weather
- **"Adjust" on each row** opens the same weather override the Weather tab has (sky, rain, wind,
  air temperature, from an hour) **plus a water temperature for that day**.
  - **Weather:** saved per lake and date under the existing key `solunar.wx.<lat>,<lon>.<date>`,
    so the main page and the planner share it.
  - **Water temperature:** store it under a new key, e.g. `solunar.water.<lat>,<lon>.<date>`. Days
    without one use the setup bar's water temperature.
- **Tapping a day** sets the main date to that day, so the hero, chart and tabs show it in full,
  and scrolls to the hero.
- **Not now:** comparing lakes, saving or sharing a plan.

## How to compute a day (reuse what the app does in `updateRating()` in `js/app.js`)

For each date in the range:
1. **Day and sun/moon:** `TimeZone.dayBounds(date, tz)`, then
   `Solunar.computeDay(lat, lon, day)`.
2. **Weather:**
   - Forecast and past days: one download for the whole range (see below), sliced per day.
   - Days with an override: `Weather.withOverride(fetched, { ...override, fromMs }, day)`.
   - Outlook days with no override: `weather = null`. The rating then leaves weather out and says
     so.
3. **Water temperature:** the day's own, or the setup bar's.
4. **Phase:**
   - `Turnover.assess({...})`, as in `assessLayers()`, with `date: day.noon`.
   - `Turnover.seasonFromDate`.
   - `Species.phaseFor(species, waterF, season, turningOver, null, { date: day.noon, lat })`.
5. **Rating:** `Scoring.scoreDay(input)` and `Scoring.scoreHours(input)`, with the same inputs as
   `updateRating()`:
   - oxygen
   - `turnover: Turnover.factor(...)`
   - `sunAltitude`, `moonLight`, `clarityFt`
   - `coolRefuge`
   - `lakeAreaHa`

   Best hours come from `scoreHours(...).best`.

Factor the per-day rating out of `updateRating()` into a function both can call, rather than
copying it.

## Weather for a range (`js/weather.js`: add one function, change nothing else)

- **Today:** `fetchDay` gets one day (plus a day either side) from the forecast or archive API,
  picked by `sourceFor`.
- **Add:** `fetchRange(lat, lon, startDate, endDate, todayStr)`:
  - one forecast request for the part within the forecast window, plus one archive request for
    any past part
  - hourly data in the same shape as `fetchDay`
  - for each day, whether it's forecast, outlook or past
- **Keep the request count low.** Open-Meteo is free but rate-limited. Don't fetch per day.

## Speed

A month of days is about 30 × (one Solunar day plus scoring), roughly a second in the browser.
That's fine, but:
- Compute in small batches so the page stays responsive.
- Cache per date until the lake, species, water temperature or weather changes.

## Checks before handing back

- **Ranges:** a 7-day range starting today (forecast rows), a range reaching 20–30 days out
  (outlook rows), and a past range (past rows).
- **Adjust on an outlook day:** the row's rating changes, and the same day on the main page shows
  the same weather and rating.
- **Tap a day:** the main date changes, and the hero shows that day.
- **Phone width (375 px):** the rows are readable, with nothing running off the side.
- `npm test` passes, with no console errors. Add a small test for `fetchRange`'s day marking if
  you can, using a stubbed `fetch`.
- **Update `docs/PROJECT_STATE.md`** (§3 "Layout", and §6 "Next", item 5: done) and the About
  page's "What it does" list.
