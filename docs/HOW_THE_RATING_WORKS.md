# How the rating works

> **Out of date (2026-10-05):** the rating is being reworked and calibrated (v1.13; see
> `docs/PROJECT_STATE.md` §6). The timing score now has sunrise/sunset, period and moon
> phase parts; boosts are tempered; high scores are compressed; moonlight counts only with
> the moon up. This page will be rewritten when the numbers are final.

This page explains, in plain terms, how Solunar Tactical turns the moon, sun, weather,
water and the target species into the day rating, the "Bite by hour" chart and the
"Where to Look" advice. Every number here comes from the code; the file that holds it is
named so you can find and change it.

- Species settings (editable, no code): `data/species.json`, field guide in `data/README.md`.
  For a spreadsheet view, see `docs/tables/` (made by `python tools/export_tables.py`).
- Tuning numbers (code): the constants at the top of `js/scoring.js` (rating) and
  `js/turnover.js` (turnover and thermocline).

---

## 1. The big picture

```
For each solunar period of the day (and each clock hour for the chart):

   SOLUNAR SCORE (1–10)      how good this time is by the moon and sun alone
 × CONDITIONS (×0.4 – ×1.6)  weather, light, night, season, water: each a small multiplier
 = PERIOD SCORE (1–10)       capped at 1 and 10

   Hard stop: water too hot for the species, or far too little oxygen -> the score is 1.

DAY RATING = the best period's score
STARS      = score ÷ 2, in half stars (1 = ½ star, 5 = 2½, 10 = 5 of 5)
LABEL      = POOR under 3 · FAIR 3–5 · GOOD 5–6.5 · VERY GOOD 6.5–8.5 · EXCELLENT 8.5+
```

The solunar periods are the four moon events of the day:

| Period | Moon event | Window |
|---|---|---|
| Major: Zenith | Moon overhead | ±60 min (~2 hours) |
| Major: Nadir | Moon underfoot | ±60 min |
| Minor: Moonrise | Moon rises | ±30 min (~1 hour) |
| Minor: Moonset | Moon sets | ±30 min |

A period "lines up with sunrise/sunset" when its window overlaps the hour either side of
sunrise or sunset. That's shown as a badge and counts in the score (below).

---

## 2. Step 1: the solunar score (moon and sun)

The solunar score has two parts:

**Moon phase part (45% of the score).** 1 on the day of the new or full moon, easing to 0
five days away (a smooth curve). Each species weights the two: `lunar.newMoonWeight` and
`lunar.fullMoonWeight` (0–1). The stronger of the two counts.

**Period part (55%).** The period's type weight (`lunar.majorWeight` or `minorWeight`,
0–1) times how well it lines up with sunrise or sunset:

- center within 30 minutes of sunrise or sunset: full value
- 2 hours or more away: 35% of full value
- in between: a straight line from 100% down to 35%

```
raw score = 1 + 9 × (0.45 × moon phase part + 0.55 × period part)
```

**Moon sensitivity.** `lunar.sensitivity` (0–1) says how much the moon matters for the
species at all. Below 1, the score is pulled toward the middle (5.5):
`score = 5.5 + sensitivity × (raw − 5.5)`. Perch (0.2) barely move from 5.5; muskie (1.0)
use the full range.

---

## 3. Step 2: conditions (multipliers)

Each condition that applies gives a multiplier: above 1 helps, below 1 hurts. They are
multiplied together and the total is kept between ×0.4 and ×1.6, so no single day of
weather can wipe out or double the moon and sun picture. In the app's reason list,
▲ = helps, ▼ = hurts, ✖ = hard stop, • = information.

| Condition | What it looks at | Effect | Species setting |
|---|---|---|---|
| **Pressure** | Change over the last 3 hours | Falling: up to ×1.25 ("feeding before a front"). Rising: down to ×0.70 ("slow after a front"). Full effect at a 0.06 in change; under 0.02 in counts as steady. High and steady (30.20+ inHg): ×0.85. All scaled by sensitivity. | `pressure.sensitivity` (0–1) |
| **Wind** | That hour's wind speed | In the ideal range: ×1.15. Calmer: ×0.95. Stronger: easing down to ×0.80 at the max. Over the max: ×0.70. | `wind.idealMinMph`, `idealMaxMph`, `maxMph` |
| **Light** (daytime only) | Cloud cover × how high the sun is | For light-shy fish, bright sun high overhead hurts (down to ×0.80 at full preference) and overcast helps (up to ×1.20). Low morning or evening sun counts as dim. Full glare from 50° sun height up. | `light.lowLightPreference` (−1 to 1) |
| **Night** (full darkness: sun more than 6° below the horizon, i.e. after civil dusk and before civil dawn) | The species' night value for the season | Night value above 1: a better night bite; below 1: fish feed little after dark. **A night bonus is scaled by conditions:** full in clear water (10+ ft) after a sunny day; about 60% at 6 ft, 25% at 3 ft or murkier; half after an overcast day (80%+ cloud). Unknown clarity counts 75%, unknown day 85%. Penalties (daytime feeders) aren't scaled. | `light.night`, and `night` per phase |
| **Moonlit night** | Full moon × how clear the night is | Night periods: up to ×1.30 for strong moonlight feeders. The next day's daytime periods: the same amount down ("fish fed overnight"). | `lunar.fullMoonNightFeeding` (0–1) |
| **Heavy rain** | That hour's rain | ¼ in per hour or more: ×0.85 | — |
| **Season** (needs water temperature) | The species' seasonal phase for the water temperature and season | The phase's `activity` (e.g. 1.2 = strong feeding period, 0.6 = slow) | `phases[].activity` |
| **Too hot** (needs water temperature) | Water at or above the species' limit | Hard stop (score 1), except deep-water species like lake trout | `waterTempF.lethalMax` |
| **Release warning** | Water at or above a temperature where released fish often die | Information only (muskie 78°F, stripers 77°F) | `releaseWarningF` |
| **Spawning moon** | Bluegill and redear in their spawn phase near the full moon | ×1.15 from 4 days before the full moon to 2–3 days after | `spawnMoonBonus` |
| **Turnover** | The lake model (section 5) | Turnover likely: ×0.85 in clear lakes to ×0.55 in fertile ones; cooling toward turnover north of 40°N: ×1.08; after turnover: ×0.95 then ×1.10. Scaled by how the species reacts and how likely the lake is to stratify at all. | `turnover.effect` |
| **Oxygen** | Estimated (or your measured) dissolved oxygen | Plenty: ×1. Within 1.5 mg/L of the species' minimum: ×0.85. Below the minimum: ×0.60. Below 75% of it: hard stop. Deep-water species ignore surface oxygen. | `oxygen.minMgL` |

Without a water temperature, the Season, Too hot and Release rules are skipped. The
species' default night value (`light.night`) is then used for the night rule all year.
Dawn and dusk (civil twilight) are never "night": they get the sunrise/sunset boost instead.

---

## 4. A worked example

Muskie on a clear lake (14 ft clarity) in July: water 74°F (the Summer phase), new moon
in about a day, a sunny morning, clouding up to 60% in the afternoon, wind 12 mph (7 mph
in the evening), and pressure starting to fall in the evening. Muskie settings: moon
sensitivity 1, new and full moon weight 1, major 1, minor 0.8, pressure sensitivity 0.5,
ideal wind 10–25 mph, low-light preference 0.8, Summer night value 1.35.

| Period | Solunar score | Conditions | Score |
|---|---|---|---|
| Zenith 8:15 PM (lines up with sunset) | 9.45 | pressure falling ×1.075 · wind 7 mph, calm ×0.95 · partly cloudy, sun low ×1.154 · Summer ×1.0 = **×1.178** | 11.1 → **10.0** (capped) |
| Moonset 1:30 AM | 5.89 | wind ideal ×1.15 · night bite, clear water after a sunny day ×1.35 · Summer ×1.0 = **×1.552** | **9.14** |
| Moonrise 2:00 PM | 5.89 | wind ideal ×1.15 · bright sun high at 68° ×0.888 · Summer ×1.0 = **×1.021** | **6.01** |
| Nadir 7:50 AM | 6.23 | wind ideal ×1.15 · bright sun at 32° ×0.972 · Summer ×1.0 = **×1.118** | **6.97** |

How the Zenith solunar score of 9.45 is built: the moon phase part is 0.86 (1.2 days from
the new moon), and the period part is 1.0 (a major period within 10 minutes of sunset).
That gives 1 + 9 × (0.45 × 0.86 + 0.55 × 1.0) = 9.45.

**Day rating: 10.0, EXCELLENT, 5 stars, best period Zenith.** The moonset period after
midnight is the second best because of the summer night bite. The 2 PM period has the
same solunar score but is pulled down by the high, bright sun.

---

## 5. The lake model (turnover, layers, oxygen)

`js/turnover.js` and `js/lake.js`, from the lake data (LAGOS-US) and your entries.

- **Trophic state:** Carlson TSI from summer clarity, chlorophyll and phosphorus.
  Oligotrophic below 40, mesotrophic 40–50, eutrophic 50–70, hypereutrophic 70+; "near X"
  within 3 points of a boundary.
- **Does the lake stratify?** Lathrop–Lillie ratio from max depth and area (above 3.8:
  stratifies; above 3.0: on and off; otherwise it mixes). With depth only: 30+ ft
  stratifies, 16–30 ft on and off. Unknown depth: a likelihood from the TSI.
- **Season:** water cooling from Aug 1 (Aug 15 south of 36°N) through January, warming the
  rest of the year; two or more logged surface temperatures 2°F apart override it.
- **Fall turnover temperature:** about 53°F at 43°N, ±0.5°F per degree of latitude, −1°F if
  over 100 ft deep, +1°F if under 40 ft; "turnover likely" within ±3°F of it. Your own
  value or a depth reading (surface and bottom within 3°F = mixed) overrides it.
- **Thermocline:** your entry, else a depth reading, else an estimate from the lake's size,
  scaled by time of year (about half the late-summer depth in May, 1.3× by mid-October).
- **Oxygen estimate:** saturation for the water temperature and elevation, times a share
  that falls as the lake gets more fertile, with a day–night swing (lowest about 5 AM).

---

## 6. Seasonal phases ("Where to Look")

Each species has 7–9 seasonal phases (Winter, Pre-spawn, Spawn, Summer, Early fall,
turnover, Late fall…), each with a water-temperature band and a direction (warming,
cooling or any). The app picks the phase whose band holds the surface temperature for the
current season; a phase tied to the season beats an "any" phase; outside every band it
takes the nearest. When the lake model says turnover, the species' turnover phase is used.

The phase supplies the depth, where, when and mood text, the Season multiplier
(`activity`), the night value (`night`), big-fish and regulation notes, and forage tips.
Below it, "Today's conditions" lists the species' tips that match today (sun, wind,
pressure, rain, a night best period, clarity, a fertile lake in summer). Fish survey data
adds forage tips for the cisco, shad, smelt or alewife in the lake, and a warning if the
target species was never recorded there.

---

## 7. The "Bite by hour" chart

Each clock hour is scored like a period, sampled at its middle:

- **Inside a solunar period:** the hour scores exactly like the period.
- **Within an hour past a period's window:** its value fades to nothing.
- **Dawn and dusk without a period:** worth 30% of a full period on their own.
- **Moon phase:** its part only counts in proportion to how close a period is (dawn and
  dusk alone get half).
- **Conditions:** each hour uses its own weather, sun height, oxygen and night rule.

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
  has blown from one side for hours, and how reliable a forecast is for far-out dates.
  Planned next (step 4).
- **Boat traffic, water level and current:** no data source.

---

## 10. Where each piece lives

| What | File |
|---|---|
| Moon and sun times, periods, twilight, sun height | `js/solunar.js` |
| The rating (all of sections 1–4 and 7) | `js/scoring.js` |
| Turnover, layers, thermocline | `js/turnover.js` |
| Trophic state, oxygen estimate, water samples | `js/lake.js` |
| Seasonal phase choice, species file loading and checks | `js/species.js` |
| Weather download and pressure trend | `js/weather.js` |
| Fish survey data and its wording | `js/fishdb.js` |
| Page wiring and display | `js/app.js` |
| Species settings | `data/species.json` (guide: `data/README.md`) |
| Spreadsheet view of the species settings and lake fish data | `docs/tables/` (`tools/export_tables.py`) |
