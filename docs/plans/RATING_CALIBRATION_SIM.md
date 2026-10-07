# Handoff: rating calibration runs

> **Status 2026-10-07:** v1.13 released with the curve fitted on `draft5-all`. **Faster runs (2026-10-07):** lakes run in parallel worker threads (`--jobs N`, default CPU threads − 2) and each lake's sun and moon days are cached in `build/sim/solunar/`; the output is byte-identical to a one-at-a-time run. A full run (~178 lakes) takes about 15 minutes the first time and about 5 after that. For big dumps run the fit tool as `node --max-old-space-size=14000 tools/rating_fit.mjs ...`.

**For a separate chat.** The job is to run the simulation tools, save every result and
report back. Don't change app code (`js/`, `data/`) or the tools. Don't commit; the user commits.
The tuning happens in the main chat.

## The tools

- **`tools/rating_sim.mjs`** scores every day of 2022–2024 on a list of lakes with the app's
  current code and archive weather. It counts open-water days per year in each rating band;
  ice days are counted apart.
  - Each run is saved under its own **label** in `build/sim/runs/<label>/` and is never
    overwritten.
  - A run can be compared with any earlier run (`--baseline`).
- **`tools/rating_fit.mjs`** reads a run's **dump** (all the inputs to every rating) and
  recomputes the ratings under other settings in seconds. It also checks itself against the
  run.

## Lake lists (committed, don't edit)

| File | Lakes | Use |
|---|---|---|
| `tools/rating_sim_lakes_all.json` | 178 | Full confirming runs |
| `tools/rating_sim_lakes_fit.json` | 71, a spread over every region and lake type | Dump runs for fitting |
| `tools/rating_sim_lakes.json` | 12 seed lakes | Quick tests |

## Never delete

- **`build/sim/wx_*.json`:** cached weather for every lake, about 182 MB. Open-Meteo allows only
  so many requests a day, and these files make reruns free. If a lake fails with "Daily API
  request limit exceeded", rerun it the next day; the others are reused.
- **`build/sim/runs/`:** every run's results. `v1.11` (the old rating) and `draft1` (the first
  rework) are the baselines so far.
- **`build/sim/RUNS.md`:** one line per run, appended automatically.
- **`build/sim/astronomy.browser.min.js` and `build/sim/tz.js`.**
- (`build/sim/solunar/` can be deleted any time; it is rebuilt, and a change to `js/solunar.js` or
  `js/timezone.js` starts a fresh cache by itself.)

`build/` is git-ignored, so these files exist only on this machine. Anything that must outlive
it goes in `docs/calibration/` (see step 4).

## Labels

Use short names that say what changed, in order, e.g. `draft2-fit`, `draft2-all`, `draft3-all`.
The main chat gives the label and the baseline for each job. **Never reuse a label**: the tool
refuses if it exists.

## Jobs

The main chat says which job to run. Run each from the repo root
(`C:\Users\willi\source\repos\SolunarCalculator`), in the background. They take a while.

### Job A: dump run for fitting (a few minutes)

```
node tools/rating_sim.mjs tools/rating_sim_lakes_fit.json --label <label> --baseline <baseline> --dump
node tools/rating_fit.mjs <label>
```

- **The first line** writes `build/sim/runs/<label>/` with `dump.jsonl.gz`.
- **The second line** must print `Check: ... (ok)`. If it prints `MISMATCH`, stop and report it.
- Then run the search and save its output:
  ```
  node tools/rating_fit.mjs <label> --grid > build/sim/runs/<label>/grid.txt
  ```
  It takes several minutes.

### Job B: full run (about 15 minutes for ~178 lakes the first time, ~5 after)

```
node tools/rating_sim.mjs tools/rating_sim_lakes_all.json --label <label> --baseline <baseline> --dump
node tools/rating_fit.mjs <label>
node tools/rating_fit.mjs <label> --calibrate > build/sim/runs/<label>/calibrate.txt
```

- The second line must print `Check: ... (ok)`. This run is made with the current code, so a
  `MISMATCH` here is a real problem: stop and report it.
- The third line takes a few minutes. Report the first block of `calibrate.txt` (the
  `redistribute` one): its knots and table.

### Round 3 (done 2026-10-07, `docs/calibration/draft4-all.md`; then draft5-all ran in the main chat, `docs/calibration/draft5-all.md`): Job B with label `draft4-all`, baseline `draft2-fit`

(Renamed from `draft3-all`: draft4 adds the research values, wind changes and spawn gates.
Redear was added to 14 more southern lakes already in the list, so it needs no new lakes.)

Before running it, **add about 20 lakes for the other thin species** to the end of
`tools/rating_sim_lakes_all.json` (this once, for this round; keep the file's one-lake-per-line
layout). Give each one an explicit `species` list. The species with no or almost no lakes so far:

| Species (app id) | Look for |
|---|---|
| `flathead-catfish`, `blue-catfish` | Big southern and Midwest reservoirs and river impoundments (e.g. Lake Wheeler AL, Lake Wylie, Kerr, Lake of the Ozarks) |
| `hybrid-striped-bass`, `striped-bass` | Southern and plains reservoirs stocked with them (e.g. Lake Anna VA, Lake Murray SC, Lake Ray Hubbard TX) |
| `burbot` | Deep, cold northern lakes (Minnesota, Wisconsin, North Dakota, Lake Champlain) |
| `sauger` | Big rivers' impoundments (Mississippi, Missouri, Tennessee rivers) |
| `bullheads`, `common-carp`, `buffalo`, `freshwater-drum` | Shallow, fertile Midwest lakes (Iowa, southern Minnesota, Wisconsin) |
| `pumpkinseed`, `green-sunfish`, `rock-bass`, `redear-sunfish` | Midwest and eastern natural lakes; redear in the South |
| `brown-trout`, `brook-trout`, `rainbow-trout`, `lake-trout` | Western and northeastern reservoirs and deep lakes |

Each new lake needs one Open-Meteo download (the first run fetches it). If the daily limit
stops some, rerun the next day with a new label; don't delete anything.

### Job C: quick test (about 15 seconds)

```
node tools/rating_sim.mjs --label <label> --years 2024 --only geneva
```

## After every job

1. **Check the end of the output** for "Problems" (lakes not found, weather limits). List them
   in the report.
2. **Confirm** that `build/sim/runs/<label>/` has `summary.md`, `results.csv`, `top_days.csv`,
   `lakes_used.csv` and `run.json`, and `dump.jsonl.gz` for job A. Confirm that
   `build/sim/RUNS.md` gained a line.
3. **Write the report** as `docs/calibration/<label>.md` (create the folder if needed):
   - **Header:** the label, the baseline, the lake file, the date, the commit, and the
     constants from `run.json` (copy them as they are).
   - **Table:** the "By species (all lakes)" table from `summary.md`, pasted in full. It shows
     the baseline and the new run side by side.
   - **Far from target:** species or regions far from the targets. Check:
     - north vs. south
     - clear vs. stained water
     - one-star days in open water
     - 0★ hard-stop days
   - **Oddities from `top_days.csv`:**
     - wrong seasonal phase for the date
     - unrealistic water temperatures (over about 90°F, or warm water in winter)
     - one factor driving most of the top days
   - **Job A:** the `Check` line and the top 2 results from `grid.txt` (settings and table).
   - **Don't** give tuning advice; report the numbers.
4. **Tell the user:** the report path, the run time, and any problems. The user commits
   `docs/calibration/`; `build/` stays on this machine.

## Targets (agreed with the user)

Open-water days per year, one lake, one species:

| Rating | Target days per year |
|---|---|
| 10 | 1–3 (depends on the year, maybe 5+ in a "perfect year") |
| 9.5–9.9 | 3–6 |
| 9–9.5 | 8–12 |
| 8–9 | 15–25 |
| ½★ (score under 1.5) | a few, somewhat more often than 10s, depending on the year. A great year will have extra 10s and probably fewer days under 1.5. |
| 1★ (1.5–2.5) | about 5–10 |
| 0★ | hard stops only (lethal water with no cool deep water, very low oxygen) |

## Notes

- **Inputs:** water temperatures are estimated from air temperature (`js/watertemp.js`). Oxygen
  is left out. The season comes from the date.
- **The rating settings** are the constants at the top of `js/scoring.js`. `run.json` records
  them for every run.
- **The fit script** mirrors the scoring math. Its `Check` line proves the two still agree.
