# Species profiles (`species.json`)

Each species' settings drive the day rating. Edit the numbers, add a species, or
remove one, then reload the page. No code changes are needed.

The page loads this file over HTTP, so run the app from a web server (or your
IDE's built-in preview) rather than double-clicking `index.html`. If the file is
missing or has a JSON syntax error, the app falls back to the built-in
"General" settings and shows the error in the species card. Value problems,
such as a number out of range, are listed there too.

## Layout

```json
{
  "version": 1,
  "defaults": { ...one value for every setting... },
  "species": [ { ...profile... }, ... ]
}
```

A species only needs the settings that differ from `defaults`; anything it
leaves out is taken from `defaults`. That works per setting, so
`"wind": { "maxMph": 30 }` changes only the maximum and keeps the default ideal
range.

## Adding a species

Copy an existing entry, give it a new `id`, and change what differs. Example:

```json
{
  "id": "white-bass",
  "name": "White Bass",
  "group": "Game fish",
  "bladder": "closed",
  "notes": "Schools chase shad on windy points; spring runs up tributaries.",
  "lunar": { "sensitivity": 0.7, "majorWeight": 0.9 },
  "wind": { "idealMinMph": 8, "idealMaxMph": 18, "maxMph": 25 },
  "waterTempF": { "optimalMin": 65, "optimalMax": 78, "lethalMax": 88 },
  "oxygen": { "minMgL": 5.0 }
}
```

Watch the commas between entries; a missing or extra comma is the most common
JSON mistake.

## Fields

### Identity

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Unique key, lowercase with dashes (e.g. `yellow-perch`). Remembered as your last choice, so avoid renaming it. |
| `name` | yes | Shown in the species list. |
| `group` | no | Heading the species is listed under (e.g. `Game fish`, `Pan fish`). |
| `bladder` | no | `closed` (physoclistous: bass, walleye, crappie, perch, sunfish) or `open` (physostomous: pike, trout, catfish, striper). Shown as information; the pressure effect itself comes from `pressure.sensitivity`. |
| `deepWater` | no | `true` for fish that live below the thermocline in summer (e.g. lake trout). Surface water temperature and oxygen are then ignored for this species. |
| `notes` | no | One or two sentences shown under the species list. |

### `lunar`: moon and solunar periods

| Field | Range | Meaning |
|---|---|---|
| `sensitivity` | 0–1 | How much the moon **phase** (new/full vs. quarter) matters. 1 = its full share of the timing score; 0 = phase ignored. Sunrise/sunset and the solunar periods count for every species; the share a species doesn't use goes to them, so every species can reach the full range. |
| `newMoonWeight` | 0–1 | Strength of the boost near a new moon. |
| `fullMoonWeight` | 0–1 | Strength of the boost near a full moon. |
| `majorWeight` | 0–1 | Value of major periods (moon overhead/underfoot, ~2 hours). Set a little below `minorWeight`: no data favour majors (0.8 for muskie, 0.9 for most). |
| `minorWeight` | 0–1 | Value of minor periods (moonrise/moonset, ~1 hour). 1.0 for every species. |
| `riseSetOffsetMin` | 0–120 (optional, default 0) | Moves minor windows: moonrise windows this many minutes before moonrise, moonset windows after moonset (muskie 30, from Joe Bucher). |
| `fullMoonNightFeeding` | −1 to 1 | Moonlight in full darkness, counted only while the moon is up and scaled by its brightness, the cloud and the water clarity. Positive: night hunters that see well by moonlight (muskie 0.8, walleye 0.4, bass 0.2–0.3). Negative: bright nights put fish off (brown trout −0.4, catfish −0.1 to −0.2). 0: daytime feeders. No next-day penalty. |

### `pressure`: barometer

| Field | Range | Meaning |
|---|---|---|
| `sensitivity` | 0–1 | Reaction to pressure changes. Falling pressure before a front raises the rating; rising pressure after a front, or high steady pressure (30.20+ inHg), lowers it. Closed-bladder fish are typically 0.7–1.0, open-bladder fish 0–0.4. |

### `wind`

| Field | Unit | Meaning |
|---|---|---|
| `idealMinMph`, `idealMaxMph` | mph | Wind in this range raises the rating a little (×1.05). No wind effect in "under ice" phases. |
| `maxMph` | mph | Above the ideal range the rating drops gradually from the in-range value, and drops more past this speed. On big lakes the app caps it lower (waves grow with fetch: about 29 mph under 250 acres down to 18 mph over 60,000 acres, 5 mph lower in water under 60°F). The in-range bonus applies only in daylight and not during the spawn (nesting fish want shelter; the ideal top is 4 mph lower then). |
| `calmPenalty` | true / false (default false) | Calmer than the minimum lowers the rating slightly (×0.95) only when true (pike, rainbow and brown trout, rock bass); otherwise calm is neutral. |

### `light`: cloud cover, sun height and night

| Field | Range | Meaning |
|---|---|---|
| `lowLightPreference` | -1 to 1 | 1 = loves low light (overcast raises, bright sun lowers). 0 = indifferent. Negative values favor bright days. Applies to daytime hours only. Brightness is clear sky times the sun's height, so bright sun high overhead at 1 PM counts more than bright sun low in the sky at 8 AM. |
| `night` | 0.4 to 1.5 | The night bite compared with daytime. Above 1, the night counts as prime time in the timing, like dawn and dusk: (night − 1) / 0.5 of a dusk (1.25 = half, 1.5 = a full dusk), times how dark it is (by the sun's height: civil twilight up to 5%, nautical 50%, astronomical 100%), handing off with the dawn/dusk credit (the higher counts, never both). Scaled down in stained water and after an overcast day. Below 1, a multiplier on dark hours (daytime feeders). A phase's own `night` wins over this one. |
| `nightNeedsClearWater` | true / false (default true) | false for species that feed by smell and touch (catfish, bullheads, burbot): stained water doesn't weaken their night bite. The overcast-day scaling still applies (a sunny day warms even dark water more). |

### `waterTempF`: surface water temperature (from the Water Body card)

| Field | Unit | Meaning |
|---|---|---|
| `optimalMin`, `optimalMax` | °F | Within this range raises the rating. Colder lowers it gradually. |
| `lethalMax` | °F | At or above this the rating drops to the minimum (a hard stop). Between `optimalMax` and this it falls steadily. Remove it, or set it to `null`, for no hard stop. |

### `oxygen`: dissolved oxygen (from the Water Body card)

| Field | Unit | Meaning |
|---|---|---|
| `minMgL` | mg/L | Below this the rating falls sharply, and below 75% of it the rating drops to the minimum (fish are in survival mode). Up to 1.5 mg/L above it the rating is slightly lowered. |

### `phases`: the seasonal pattern (drives "Where to Look" and the rating)

A list of the species' seasonal phases. The app picks one from the surface water
temperature and the season (water warming in spring/summer, cooling in fall). A
species without `phases` uses the generic list in `defaults`.

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Shown as "Walleye: Early fall". |
| `tempMinF`, `tempMaxF` | yes (except the turnover phase) | Surface °F band for this phase. |
| `direction` | yes (except the turnover phase) | `warming`, `cooling` or `any`. Where bands overlap, a phase tied to the season wins over an `any` phase; outside every band, the nearest band is used. |
| `activity` | yes | Rating multiplier while in this phase, 0–2 (1 = neutral; 1.2 = a strong feeding period; 0.6 = slow). Replaces the old optimal-temperature rule; `lethalMax` still applies. |
| `turnover` | no | `true` marks the phase used while the lake model says fall turnover is likely (no temperatures needed). |
| `depthFt`, `where`, `when`, `mood` | no | The "Where to Look" text. |
| `thermocline` | no | `{ "aboveFt": 10, "belowFt": 0 }`: when the lake's thermocline is known or estimated, also shows "Here: about X–Y ft" (thermocline minus `aboveFt` to thermocline plus `belowFt`). |
| `bigFish` | no | Extra line for trophy-size fish ("Big fish: …"). |
| `closedSeason` | no | `true` shows a "check your state's regulations" note (spawning periods). |
| `night` | no | The night bite in this phase (0.4–1.5), overriding the species' `light.night`; e.g. muskie in summer 1.25. |
| `notes` | no | Any other tip for the phase. |

### Other species fields

| Field | Meaning |
|---|---|
| `conditions` | Text tips shown under "Where to Look" when they apply today: `sun`, `wind`, `front`, `rain`, `night`, `lowOxygen`, `clarity`. |
| `turnover.effect` | How turnover affects the species: `full` (default), `twoThirds`, `half`, `none`, `positive` (trout that spawn during turnover) or `scatterThenBreakout` (stripers: scattered, then a strong bite after). |
| phase `tempMaxFSouth` | °F (optional) | The phase's top temperature south of 37°N (walleye spawn: 55°F in the south vs 50°F in the north). |
| `spawnNotBefore` | `"03-15"` (optional, month-day) | Between 29 and 37°N, no spawn phase before this date (default Feb 15; pike Feb 20, muskie Mar 15), so a winter warm spell doesn't read as the spawn. |
| `spawnMoonBonus` | `{ "phase": "Spawn", "daysBefore": 4, "daysAfter": 3, "bonus": 1.15, "newMoonBonus": 1.075 }`: rating bonus around the full moon while in that phase (bluegill, redear, largemouth); optional `newMoonBonus` for a second window around the new moon (redear). |
| `ratingStretch` | 0.8 to 1.3 (optional, default 1). Spreads the scale above a "good" day (raw 7): raw' = 7 + (raw − 7) × stretch; days below are unchanged. For species that respond weakly to the weather the app models, so their best days can still rate near 10 (channel catfish 1.06, fitted with `tools/rating_fit.mjs` using `{ "stretch": { "<id>": k } }`). |
| `releaseWarningF` | Shows a catch-and-release mortality warning at or above this water temperature (muskie, stripers). |
| `forage` | Tips for lakes that hold a forage fish, keyed by `cisco`, `gizzard_shad`, `rainbow_smelt` or `alewife`: `{ "cisco": "In cisco lakes the biggest muskies…" }`. A phase can carry its own `forage` object for that season; the phase tip is used first. Shown when the lake's fish surveys (data/fish) list that forage. |

## How the rating uses these

The full explanation, with every number and a worked example, is in
`docs/HOW_THE_RATING_WORKS.md`. In short:

Each solunar period (zenith, nadir, moonrise, moonset), dawn and dusk gets its own
score. The best one becomes the day rating.

1. **Solunar timing score (1–10)** from three parts: closeness to sunrise or sunset
   (the strongest, for every species; dusk slightly ahead of dawn), being inside a
   solunar period (`majorWeight` or `minorWeight`), and the moon phase (closeness to
   new/full, weighted by `newMoonWeight`/`fullMoonWeight` and scaled by
   `lunar.sensitivity`).
2. **Conditions multiply it:** pressure, wind, light (cloud × sun height), the
   night bite (`light.night` / phase `night`, scaled by lake clarity and how sunny
   the day was), moonlight (moon up, `lunar.fullMoonNightFeeding`), heavy rain, the seasonal phase's
   `activity`, lake turnover (from
   `js/turnover.js`, scaled by the lake's trophic state and `turnover.effect`),
   the spawning moon bonus and oxygen each multiply the score (a bit up or down).
   Penalties count in full; boosts are tempered (the biggest in full, the next ones
   less). The combined effect is capped at ×0.4 to ×1.6, and high scores are
   compressed so 9s and 10s stay rare.
3. **Hard stops:** water at or above `lethalMax` in a lake with no cool deep water,
   or oxygen far below `minMgL`, drop the rating to 0 (no stars).

The "Bite by hour" chart scores every clock hour the same way: an hour inside a
solunar period scores like the period, the score fades over the hour after a
window ends, dawn and dusk count fully on their own, and each hour uses its own
weather. The species settings above apply to every hour.

The weights that turn these into a score (for example, how much of the solunar
score comes from moon phase) live at the top of `js/scoring.js`.
