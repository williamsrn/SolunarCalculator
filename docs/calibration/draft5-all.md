# Calibration run: draft5-all

- **Run:** 2026-10-07, in the main chat. Code at commit `dc5fc2d` plus staged docs (draft5:
  `b6ab987`). Lakes: `tools/rating_sim_lakes_all.json` (178 ran). Years 2022-2024. Baseline
  `draft4-all`. With the dump (66 MB+; the fit tool needs `node --max-old-space-size=14000`).
- **What draft5 changed:** see `docs/PROJECT_STATE.md` §6, "draft5 batch":
  - muskie fall values
  - phase splits (largemouth, channel catfish and bluegill pre-spawn; walleye first vs. late ice)
  - early fall tops at 72°F
  - turnover temperature by depth
  - deep-lake cool refuge
  - water-estimate sun bonus fading after midsummer
  - wind capped by lake size, with the in-range bonus in daylight only
- **Fit check:** the code's settings reproduce the run within 0.12 days/year (ok).

## Results

Average open-water days per year per lake. Targets: 10 1-3, 9.5-9.9 3-6, 9-9.5 8-12, 8-9 15-25,
½★ a few, 1★ about 5-10.

| Species | Lakes | draft4 curve: 10 / 9.5 / 9 / 8 / ½★ / 1★ | **Refitted curve: 10 / 9.5 / 9 / 8 / ½★ / 1★** | Oct% of 8+ |
|---|---|---|---|---|
| Largemouth | 154 | 1.2 / 5.1 / 14.7 / 17.8 / 6.2 / 10.7 | **2.4 / 6.5 / 14.7 / 18.6 / 3.0 / 8.2** | 13 |
| Black crappie | 152 | 1.7 / 3.4 / 6.3 / 18.2 / 4.0 / 10.1 | **2.5 / 4.0 / 7.0 / 21.1 / 1.9 / 6.2** | 14 |
| Bluegill | 138 | 1.4 / 2.3 / 6.8 / 16.5 / 2.9 / 10.1 | **2.1 / 3.0 / 7.6 / 18.0 / 0.8 / 6.5** | 13 |
| Channel catfish | 114 | 1.2 / 2.6 / 10.6 / 18.1 / 9.2 / 12.9 | **1.5 / 4.0 / 11.4 / 20.1 / 4.3 / 10.9** | 13 |
| Yellow perch | 105 | 2.0 / 4.8 / 9.7 / 22.3 / 1.2 / 3.2 | **3.2 / 5.7 / 10.1 / 25.2 / 0.5 / 2.0** | 16 |
| Smallmouth | 97 | 0.2 / 1.8 / 5.0 / 18.1 / 15.5 / 16.7 | **0.5 / 2.4 / 7.8 / 17.8 / 9.1 / 14.8** | 16 |
| Walleye | 95 | 2.3 / 4.8 / 9.5 / 17.4 / 8.3 / 11.6 | **3.3 / 6.1 / 9.6 / 18.6 / 4.5 / 9.2** | 13 |
| Northern pike | 94 | 0.0 / 1.1 / 5.3 / 17.6 / 4.9 / 5.8 | **0.1 / 1.9 / 6.2 / 19.8 / 2.4 / 5.2** | 18 |
| Muskie | 50 | 2.2 / 5.5 / 12.1 / 17.2 / 10.4 / 19.0 | **3.4 / 7.1 / 11.8 / 18.4 / 5.1 / 13.9** | 15 |
| White crappie | 38 | | **2.9 / 4.7 / 13.2 / 23.2 / 1.2 / 4.6** | 12 |
| White bass | 35 | | **1.3 / 5.2 / 16.2 / 25.6 / 0.3 / 1.7** | 12 |
| Redear | 21 | | **1.5 / 2.3 / 4.6 / 14.6 / 0.7 / 4.7** | 12 |
| Blue catfish | 18 | | **1.0 / 5.2 / 13.0 / 23.0 / 0.4 / 2.1** | 15 |
| Striped bass | 17 | | **1.3 / 7.7 / 20.2 / 27.1 / 0.0 / 0.4** | 12 |
| Lake trout | 13 | | **2.2 / 10.2 / 14.5 / 26.9 / 0.0 / 0.0** | 16 |
| Rainbow / brown / brook trout | 12 / 11 / 7 | | **0.4-0.5 / 2.7-3.4 / 6.4-8.3 / 12.8-18.2 / ~0 / 1.6-3.7** | 20-28 |
| Flathead catfish | 7 | | **3.1 / 4.7 / 8.0 / 7.9 / 29.4 / 28.0** | 17 |
| Carp / buffalo / drum / bullheads / rock bass | 2-4 | | ½★ 6-15, 1★ 14-27 | 8-20 |

**Refitted curve** (now in `js/scoring.js` `CURVE_KNOTS` and `tools/rating_fit.mjs`):
`[[3.005,1],[3.529,1.5],[4.081,2.5],[8.845,8],[9.67,9],[10.281,9.5],[10.976,9.95],[11.276,10]]`.
- **Perfect timing in ordinary weather** comes out at about 9.3, with the best season too about
  9.6; the anchor is free, as decided.
- **Distance from targets:** 0.23, the best so far (draft3 0.42).

## Findings

- **Hard stops are gone:** Lake Mead trout and perch, and the Texas stripers. Lakes 150+ ft deep
  now keep a cool refuge.
- **October share of 8+ days:** 12-17% for most species (draft4: about 31% of the top days).
  Trout stay at 20-28%; fall spawners are expected to.
- **The main species are in or near every band.** Largemouth, crappie, bluegill, walleye, perch
  and muskie have 10s at 2-3 days a year and ½★ at 1-5 days a year.
- **Still off target:**
  - **Smallmouth:** few 10s (0.5) and many low days (½★ 9, 1★ 15). The causes are its cold
    phases (Deep winter 0.5, Winter 0.8) and the stricter wind ranges.
  - **Pike:** few 10s (0.1). Pike's 10s depend on wind, which now only adds ×1.05.
  - **Muskie:** 1★ 13.9 (target 5-10). These are the open-water winter and spawn days, which
    the user accepted earlier.
  - **Flatheads, carp, buffalo, drum, bullheads and rock bass** have many ½★/1★ days. Their
    winter activity is 0.3-0.5, which matches a dormant winter. This may be realistic; it's the
    user's call.
  - **Lake trout and stripers** have a few too many 8-9s and 9.5s. These are small samples.
