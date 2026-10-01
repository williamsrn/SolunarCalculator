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
| `sensitivity` | 0–1 | How much the moon matters at all. 1 = full solunar effect; 0 = the moon is ignored and only conditions count. |
| `newMoonWeight` | 0–1 | Strength of the boost near a new moon. |
| `fullMoonWeight` | 0–1 | Strength of the boost near a full moon. |
| `majorWeight` | 0–1 | Value of major periods (moon overhead/underfoot, ~2 hours). |
| `minorWeight` | 0–1 | Value of minor periods (moonrise/moonset, ~1 hour). |
| `fullMoonNightFeeding` | 0–1 | How strongly bright full-moon nights shift feeding to night (raising night periods and lowering the next day's). 0 = no shift. |

### `pressure`: barometer

| Field | Range | Meaning |
|---|---|---|
| `sensitivity` | 0–1 | Reaction to pressure changes. Falling pressure before a front raises the rating; rising pressure after a front, or high steady pressure (30.20+ inHg), lowers it. Closed-bladder fish are typically 0.7–1.0, open-bladder fish 0–0.4. |

### `wind`

| Field | Unit | Meaning |
|---|---|---|
| `idealMinMph`, `idealMaxMph` | mph | Wind in this range raises the rating. Calmer than the minimum is slightly negative. |
| `maxMph` | mph | Above the ideal range the rating drops gradually, and drops more past this speed. |

### `light`: cloud cover

| Field | Range | Meaning |
|---|---|---|
| `lowLightPreference` | -1 to 1 | 1 = loves overcast (overcast raises, bright sun lowers). 0 = indifferent. Negative values favor bright days. Applies to daytime periods only. |

### `waterTempF`: surface water temperature (from the Water Body card)

| Field | Unit | Meaning |
|---|---|---|
| `optimalMin`, `optimalMax` | °F | Within this range raises the rating. Colder lowers it gradually. |
| `lethalMax` | °F | At or above this the rating drops to the minimum (a hard stop). Between `optimalMax` and this it falls steadily. Remove it, or set it to `null`, for no hard stop. |

### `oxygen`: dissolved oxygen (from the Water Body card)

| Field | Unit | Meaning |
|---|---|---|
| `minMgL` | mg/L | Below this the rating falls sharply, and below 75% of it the rating drops to the minimum (fish are in survival mode). Up to 1.5 mg/L above it the rating is slightly lowered. |

## How the rating uses these

Each solunar period (zenith, nadir, moonrise, moonset) gets its own score. The
best one becomes the day rating.

1. **Solunar score (1–10):** moon phase (closeness to new/full, weighted by
   `newMoonWeight`/`fullMoonWeight`) plus the period itself (`majorWeight` or
   `minorWeight`), boosted when the period lands near sunrise or sunset. It is
   then pulled toward the middle for species with low `lunar.sensitivity`.
2. **Conditions multiply it:** pressure, wind, cloud, heavy rain, the full-moon
   night shift, water temperature and oxygen each multiply the score (a bit up
   or down). The combined effect is capped at ×0.4 to ×1.6.
3. **Hard stops:** water at or above `lethalMax`, or oxygen far below
   `minMgL`, drop the rating to 1.

The weights that turn these into a score (for example, how much of the solunar
score comes from moon phase) live at the top of `js/scoring.js`.
