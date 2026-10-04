# Handoff: rating calibration simulation (old vs. new rating, many lakes)

**For a separate chat.** The job is to run the simulation and report the results; don't change
app code (`js/`, `data/`). Stage nothing and commit nothing. The user commits.

## What it does

`tools/rating_sim.mjs` uses the app's own code to score every day of the chosen years on a list
of lakes, under two ratings:

- **OLD:** v1.11, commit `f6710b2`.
- **NEW:** the working tree, a draft:
  - tempered boosts
  - top compression above 5
  - smaller season boost
  - forward-only spring phases
  - estimated water temperature
  - hard stops score 0

For each lake and species it counts open-water days per year in each rating band. Ice days are
counted separately.

## Targets (agreed with the user)

Days per year, one lake, one species:

| Rating | Target days per year |
|---|---|
| 10 | 1–3 (depends on the year, maybe 5+ on a "perfect year") |
| 9.5–9.9 | 3–6 |
| 9–9.5 | 8–12 |
| 8–9 | 15–25 |
| ½★ (score under 1.5) | a few, somewhat more often than 10s, depnending on the year.  A great year will have extra 10's and probably less under 1.5 days. |
| 1★ (1.5–2.5) | about 5–10 |
| 0★ | hard stops only (lethal water, very low oxygen) |

## Steps

1. From the repo root (`C:\Users\willi\source\repos\SolunarCalculator`), check `node --version`;
   Node 18 or newer is needed. Nothing to install.
2. **Pick lakes.**
   - Start from `tools/rating_sim_lakes.json` (12 seed lakes), then add about 120–150 more.
   - **Coverage:** north to south (MN/WI/MI down to TX/FL), clear and stained, deep and shallow,
     natural lakes and reservoirs, eastern lakes (NY/PA), plains reservoirs.
   - **Muskie:** include several muskie lakes (WI/MN/MI/IL/NY/PA).
   - **Species:**
     - Leave `species` out for lakes in states with fish surveys (MN, WI, MI, IA, and others).
       The tool then picks the default species recorded in that lake.
     - For other lakes, list the species. App ids are in `data/species.json`.
   - **Where to pin:** each pin must be on open water. The tool searches up to about 1 mile
     around the pin. A lake it can't find is listed under "Problems" in `summary.md`; move that
     pin and rerun with `--only "<name>"`.
   - **Location:** the lake must be in the lower 48 states (LAGOS-US). The Great Lakes are not
     included.
3. **Test run:**
   ```
   node tools/rating_sim.mjs --years 2024 --only geneva
   ```
   Takes about 20 s. The first run downloads Astronomy Engine, tz-lookup and the weather into
   `build/sim/` (git-ignored).
4. **Full run:**
   ```
   node tools/rating_sim.mjs --years 2022-2024
   ```
   Takes about 20 s per lake per year, so 40 lakes is about 40 min. Run it in the background.
   - Weather is cached per lake.
   - Open-Meteo is free with no key, but rate-limited. If it fails ("too many requests"), wait
     and rerun; cached lakes are reused.
   - A custom list: `node tools/rating_sim.mjs mylakes.json --years 2022-2024`.
5. **Outputs** (in `build/sim/`):
   - `summary.md`: averages by species over all lakes, then by lake and species, old vs. new.
   - `results.csv`: the same as a spreadsheet. It also has the lake's depth, clarity, TSI and
     LAGOS id.
   - `top_days.csv`: the 3 best NEW days for each lake and species, with every factor.

## Report back to the user (keep it compact)

1. The lakes used: one line each (state, type, depth, clarity), and the ones that failed.
2. The "By species (all lakes)" table from `summary.md`, pasted in full.
3. Lakes or species far from the targets, old or new. Look for:
   - too many or too few 8+, 9+ or 10 days
   - too many 1★ days in open water
   - the south vs. the north
   - clear vs. stained water
4. **Oddities** from `top_days.csv`:
   - wrong seasonal phase for the date (e.g. "Spawn" in July, "Late fall" in March)
   - unrealistic water temperatures
   - one factor driving most top days
5. Attach or point to `build/sim/summary.md` and `results.csv`. Don't interpret beyond the
   numbers; the tuning happens in the main chat.

## Notes

- Water temperatures are estimated from air temperature (`js/watertemp.js`), roughly within a
  few degrees.
- Oxygen is left out. The season comes from the date, as in the app without logged readings.
- NEW tuning constants are at the top of `js/scoring.js`:
  - `BOOST_WEIGHTS`
  - `SEASON_BOOST_SHARE`
  - `SOFT_START` / `SOFT_SCALE` / `SOFT_CEILING`

  Don't change them in this chat.
