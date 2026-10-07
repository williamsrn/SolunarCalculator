# Calibration run: draft4-all

- **Label:** draft4-all
- **Baseline:** draft2-fit (its saved results for the same lakes, not re-scored; it covers only the 71 fit-list lakes, so the draft2-fit rows below use fewer lakes than the draft4-all rows)
- **Lake file:** tools/rating_sim_lakes_all.json, 178 lakes in the file; **176 ran, 2 problems** (below)
- **Date:** 2026-10-07 (finished 2026-10-07 06:01 UTC; run time 117 minutes)
- **Commit:** 4b9d191 (uncommitted changes in js/ or data/: none)
- **Years:** 2022-2024
- **Dump:** yes (build/sim/runs/draft4-all/dump.jsonl.gz, 66 MB)

## Problems and what was done

- Lake Onalaska WI: no lake outline at or near 43.95, -91.25; move the pin onto open water
- Otsego Lake NY: no lake outline at or near 42.78, -74.95; move the pin onto open water

- **Those two pins were my mistake** (I copied the wrong coordinates from my pin test). I corrected them in tools/rating_sim_lakes_all.json (Onalaska 43.92, -91.28; Otsego 42.76, -74.90) but did **not** rerun them, so draft4-all has no Onalaska or Otsego rows. Their cached weather was fetched with the old pins, about 3 km away. Open-Meteo's grid cell is much larger, so a rerun would use that cached file.
- **The first attempt at this run died silently** after lake 155 of 178 (about 108 minutes in) with exit code 1, no error text, and nothing saved. Cause not found: no Windows crash record, memory was fine, and the first new lake runs fine alone. It was rerun from the start with node's heap raised to 8 GB (`--max-old-space-size=8192`); the rerun finished without trouble.
- **`node tools/rating_fit.mjs draft4-all` crashes on this dump:** `Cannot create a string longer than 0x1fffffe8 characters` (rating_fit.mjs line 51). The dump is bigger than Node's roughly 512 MB limit for one string, because that line unzips the whole file into a single string. I did not change tools/rating_fit.mjs. I ran a **temporary copy** (build/sim/rating_fit_stream.mjs) that differs from the repo tool in only three places: it reads the dump line by line instead of all at once, it imports the streaming functions instead of `gunzipSync`, and its `ROOT` is the repo path. All scoring math is the same lines. Both the check and the calibration below come from that copy.
- **One earlier report needs a correction (my error).** In docs/calibration/draft2-fit.md I compared the **8+** column with the 15-25 target. That target is for the **8-9** column alone. The 8-9 and 9-9.5 numbers in that report are correct; the statements about 8+ counts being "over 25" or "in 15-25" are not meaningful. This report uses the band columns.
- **Test run left behind:** build/sim/runs/dbg-wheeler/ (a 2024-only Wheeler Lake test, with a line in RUNS.md) from looking for the crash cause.

## Constants (copied from run.json)

**scoring.js**
```
const TIMING_SHARES = { twilight: 0.40, period: 0.25, phase: 0.35 };
const PHASE_DAYS = 5;
const ALIGN_FULL_MIN = 30;
const ALIGN_ZERO_MIN = 120;
const DAWN_WEIGHT = 0.9;
const MS_PER_HOUR = 60 * 60 * 1000;
const HOUR_FADE_MIN = 60;
const ENV_MIN = 0.4;
const ENV_MAX = 1.6;
const BOOST_WEIGHTS = [1, 0.9, 0.8, 0.7];
const SEASON_BOOST_SHARE = 0.2;
const SEASON_LOW_SHARE = 0.6;
const REFUGE_MULT = 0.75;
const CURVE_KNOTS = [[3.344, 1], [3.802, 1.5], [4.315, 2.5], [9.001, 8], [9.81, 9],
        [10.471, 9.5], [11.196, 9.95], [11.496, 10]];
const PRESSURE_STEADY = 0.02;
const PRESSURE_FULL = 0.06;
const PRESSURE_FALL_BONUS = 0.25;
const PRESSURE_RISE_PENALTY = 0.3;
const PRESSURE_HIGH_INHG = 30.2;
const PRESSURE_HIGH_PENALTY = 0.15;
const WIND_IDEAL = 1.05, WIND_CALM = 0.95, WIND_STRONG_MIN = 0.8, WIND_TOO_ROUGH = 0.7;
const LIGHT_EFFECT = 0.2;
const SUN_FULL_ALT = 50;
const SUN_LOW_ALT = 20, SUN_HIGH_ALT = 40;
const HEAVY_RAIN_IN_HR = 0.25, HEAVY_RAIN = 0.85;
const MOONLIGHT_EFFECT = 0.3;
const NIGHT_CLARITY = [[3, 0.25], [6, 0.6], [10, 1]];
const NIGHT_CLARITY_UNKNOWN = 0.75;
const NIGHT_DAY_CLOUD = [[30, 1], [80, 0.5]];
const NIGHT_DAY_UNKNOWN = 0.85;
const NIGHT_SUN_ALT = -6;
const NIGHT_FALLBACK_MIN = 45;
const TEMP_OPTIMAL = 1.1, TEMP_AT_LETHAL = 0.4, TEMP_COLD_FLOOR = 0.5, TEMP_COLD_SPAN_F = 25;
const OXYGEN_MARGIN = 1.5;
const OXYGEN_NEAR_MIN = 0.85, OXYGEN_BELOW_MIN = 0.6, OXYGEN_VETO_FRACTION = 0.75;
const LABELS = [[8.5, 'EXCELLENT'], [6.5, 'VERY GOOD'], [5, 'GOOD'], [3, 'FAIR'], [0, 'POOR']];
const GOOD_SCORE = 5;
```

**watertemp.js**
```
const LAG_DAYS = [[15, 7], [40, 10], [100, 13]];
const LAG_UNKNOWN = 10;
const COOLING_LAG = 1.3;
const SUN_BONUS_F = 5;
const SUN_BONUS_FROM = 39, SUN_BONUS_FULL = 70;
const ICE_F = 33;
const HOT_KNEE_F = 82, HOT_SLOPE = 0.3;
const MIN_DAYS = 21;
const TREND_DAYS = 7, TREND_F = 1;
```

## By species (all lakes); draft2-fit = baseline, draft4-all = this run

Columns: 10, 9.5-9.9, 9-9.5, 8-9, 8+ (the sum of those four), ½★, 1★, 0★ are open-water days per year.

| Species | Lakes | Version | Open days | Mean | 10 | 9.5–9.9 | 9–9.5 | 8–9 | 8+ | ½★ | 1★ | 0★ | Ice days | Ice mean |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| muskellunge | 21 | draft2-fit | 319.2 | 5.2 | 0.0 | 0.2 | 1.7 | 15.2 | 17.1 | 0.0 | 11.3 | 0.0 | 46.4 | 3.3 |
| muskellunge | 50 | draft4-all | 309.8 | 5.0 | 3.6 | 6.1 | 12.7 | 18.0 | 40.4 | 7.9 | 16.4 | 0.0 | 55.7 | 3.5 |
| walleye | 34 | draft2-fit | 327.1 | 6.1 | 0.0 | 0.1 | 1.3 | 17.2 | 18.6 | 0.0 | 0.1 | 0.0 | 38.3 | 5.3 |
| walleye | 94 | draft4-all | 318.8 | 5.6 | 4.4 | 7.3 | 11.4 | 19.7 | 42.7 | 1.4 | 6.6 | 0.0 | 46.6 | 3.7 |
| largemouth-bass | 66 | draft2-fit | 347.4 | 6.1 | 0.0 | 0.0 | 1.1 | 25.8 | 26.9 | 0.0 | 0.1 | 0.5 | 17.8 | 4.6 |
| largemouth-bass | 154 | draft4-all | 341.4 | 5.5 | 2.5 | 7.8 | 16.1 | 18.5 | 44.9 | 3.0 | 7.5 | 0.0 | 23.8 | 4.0 |
| smallmouth-bass | 43 | draft2-fit | 329.9 | 5.5 | 0.0 | 0.0 | 0.2 | 8.3 | 8.5 | 0.0 | 0.6 | 3.0 | 35.4 | 4.1 |
| smallmouth-bass | 96 | draft4-all | 322.4 | 5.1 | 0.4 | 2.6 | 8.1 | 19.6 | 30.8 | 9.8 | 13.8 | 1.0 | 43.0 | 3.1 |
| black-crappie | 65 | draft2-fit | 345.9 | 6.5 | 0.0 | 0.0 | 1.2 | 27.2 | 28.3 | 0.0 | 0.0 | 2.0 | 19.3 | 6.4 |
| black-crappie | 151 | draft4-all | 337.4 | 5.3 | 2.4 | 4.4 | 9.1 | 19.1 | 35.0 | 2.7 | 7.7 | 0.2 | 27.9 | 4.4 |
| bluegill | 59 | draft2-fit | 345.9 | 6.8 | 0.0 | 0.0 | 2.4 | 36.0 | 38.4 | 0.0 | 0.0 | 0.6 | 19.4 | 6.2 |
| bluegill | 137 | draft4-all | 336.3 | 5.2 | 2.8 | 3.0 | 8.8 | 17.0 | 31.5 | 1.9 | 8.0 | 0.0 | 28.9 | 4.0 |
| northern-pike | 36 | draft2-fit | 328.9 | 6.9 | 0.0 | 0.0 | 2.6 | 42.6 | 45.2 | 0.0 | 0.0 | 0.7 | 36.5 | 7.0 |
| northern-pike | 92 | draft4-all | 316.4 | 5.3 | 0.1 | 1.7 | 7.3 | 19.4 | 28.5 | 2.1 | 4.1 | 0.3 | 49.0 | 4.9 |
| yellow-perch | 43 | draft2-fit | 331.0 | 6.9 | 0.0 | 0.0 | 2.0 | 44.1 | 46.1 | 0.0 | 0.0 | 4.2 | 34.4 | 6.9 |
| yellow-perch | 103 | draft4-all | 319.9 | 5.9 | 2.4 | 4.8 | 11.2 | 22.8 | 41.3 | 0.5 | 2.5 | 1.6 | 45.6 | 5.2 |
| channel-catfish | 46 | draft2-fit | 353.5 | 6.4 | 0.0 | 0.1 | 0.6 | 34.4 | 35.2 | 0.0 | 0.2 | 0.0 | 11.7 | 4.0 |
| channel-catfish | 114 | draft4-all | 349.3 | 5.3 | 1.6 | 4.5 | 10.1 | 22.4 | 38.6 | 4.0 | 9.4 | 0.0 | 15.9 | 3.3 |
| sauger | 1 | draft2-fit | 286.0 | 6.7 | 0.0 | 0.0 | 1.7 | 25.3 | 27.0 | 0.0 | 0.0 | 0.0 | 79.0 | 6.8 |
| sauger | 3 | draft4-all | 338.7 | 5.8 | 3.6 | 6.3 | 11.2 | 21.9 | 43.0 | 0.1 | 1.9 | 0.0 | 26.3 | 6.0 |
| white-bass | 18 | draft2-fit | 363.2 | 6.4 | 0.0 | 0.0 | 0.7 | 20.9 | 21.6 | 0.0 | 0.0 | 0.0 | 1.9 | 5.4 |
| white-bass | 35 | draft4-all | 363.5 | 5.9 | 1.3 | 6.0 | 15.8 | 27.7 | 50.8 | 0.3 | 1.4 | 0.0 | 1.6 | 4.8 |
| white-crappie | 19 | draft2-fit | 365.0 | 6.6 | 0.0 | 0.0 | 1.2 | 30.3 | 31.6 | 0.0 | 0.0 | 0.0 | 0.0 |  |
| white-crappie | 38 | draft4-all | 365.0 | 5.6 | 2.6 | 5.7 | 15.9 | 21.6 | 45.8 | 1.5 | 4.5 | 0.0 | 0.0 |  |
| blue-catfish | 10 | draft2-fit | 365.0 | 6.3 | 0.0 | 0.1 | 0.9 | 19.2 | 20.3 | 0.0 | 0.0 | 0.0 | 0.0 |  |
| blue-catfish | 18 | draft4-all | 365.0 | 5.6 | 0.9 | 5.3 | 11.5 | 20.4 | 38.1 | 0.6 | 1.7 | 0.0 | 0.0 |  |
| redear-sunfish | 3 | draft2-fit | 365.0 | 5.8 | 0.0 | 0.0 | 1.2 | 9.9 | 11.1 | 0.0 | 0.0 | 0.0 | 0.0 |  |
| redear-sunfish | 21 | draft4-all | 365.0 | 5.2 | 2.1 | 2.9 | 4.9 | 14.1 | 24.0 | 1.2 | 4.2 | 0.0 | 0.0 |  |
| striped-bass | 9 | draft2-fit | 365.0 | 5.6 | 0.0 | 0.0 | 0.1 | 8.9 | 9.1 | 0.0 | 0.0 | 4.2 | 0.0 |  |
| striped-bass | 17 | draft4-all | 365.0 | 5.9 | 1.3 | 9.2 | 20.7 | 25.6 | 56.8 | 0.0 | 0.3 | 3.8 | 0.0 |  |
| rainbow-trout | 7 | draft2-fit | 335.9 | 6.1 | 0.0 | 0.0 | 0.0 | 18.0 | 18.0 | 0.0 | 0.0 | 29.3 | 29.3 | 6.8 |
| rainbow-trout | 12 | draft4-all | 322.7 | 5.1 | 0.2 | 2.3 | 5.8 | 15.2 | 23.5 | 0.2 | 5.6 | 17.1 | 42.4 | 5.7 |
| brown-trout | 3 | draft2-fit | 303.7 | 6.2 | 0.0 | 0.0 | 0.2 | 14.2 | 14.4 | 0.0 | 0.0 | 0.0 | 61.7 | 5.0 |
| brown-trout | 10 | draft4-all | 305.1 | 5.2 | 0.5 | 2.6 | 6.6 | 11.6 | 21.2 | 0.0 | 5.8 | 0.0 | 60.1 | 4.1 |
| lake-trout | 3 | draft2-fit | 303.7 | 6.8 | 0.0 | 0.0 | 0.6 | 22.0 | 22.6 | 0.0 | 0.0 | 0.0 | 61.7 | 6.7 |
| lake-trout | 12 | draft4-all | 298.1 | 6.4 | 2.8 | 7.4 | 12.7 | 27.8 | 50.8 | 0.0 | 0.0 | 0.0 | 67.1 | 6.0 |
| brook-trout | 3 | draft2-fit | 303.7 | 6.6 | 0.0 | 0.0 | 0.1 | 20.9 | 21.0 | 0.0 | 0.0 | 0.0 | 61.7 | 6.7 |
| brook-trout | 7 | draft4-all | 307.6 | 5.5 | 0.2 | 2.8 | 8.3 | 17.6 | 28.8 | 0.0 | 3.3 | 0.0 | 57.7 | 5.6 |
| flathead-catfish | 7 | draft4-all | 365.0 | 4.7 | 4.3 | 5.3 | 9.4 | 8.9 | 28.0 | 22.1 | 25.1 | 0.0 | 0.0 |  |
| hybrid-striped-bass | 5 | draft4-all | 365.0 | 5.9 | 0.3 | 6.0 | 20.3 | 28.0 | 54.5 | 0.0 | 0.1 | 0.0 | 0.0 |  |
| burbot | 2 | draft4-all | 263.0 | 5.7 | 2.5 | 5.0 | 8.0 | 16.4 | 31.9 | 0.0 | 3.5 | 0.0 | 102.0 | 6.5 |
| freshwater-drum | 3 | draft4-all | 334.7 | 5.2 | 1.7 | 5.1 | 12.0 | 17.4 | 36.2 | 12.2 | 19.0 | 0.0 | 30.3 | 2.8 |
| common-carp | 3 | draft4-all | 304.7 | 5.0 | 0.1 | 2.3 | 12.8 | 17.4 | 32.6 | 24.4 | 23.2 | 0.0 | 60.3 | 2.1 |
| bullheads | 3 | draft4-all | 304.7 | 5.2 | 3.6 | 5.6 | 13.1 | 15.4 | 37.7 | 12.2 | 16.6 | 0.0 | 60.3 | 2.8 |
| buffalo | 2 | draft4-all | 359.5 | 4.9 | 0.0 | 2.0 | 4.0 | 21.4 | 27.4 | 13.2 | 21.1 | 0.0 | 5.5 | 2.8 |
| green-sunfish | 2 | draft4-all | 359.5 | 5.4 | 0.1 | 2.9 | 14.2 | 20.1 | 37.3 | 1.4 | 9.8 | 0.0 | 5.5 | 3.9 |
| pumpkinseed | 2 | draft4-all | 329.0 | 5.4 | 0.3 | 5.5 | 13.3 | 15.7 | 34.8 | 2.1 | 8.3 | 0.0 | 36.0 | 4.0 |
| rock-bass | 2 | draft4-all | 329.0 | 4.6 | 0.8 | 2.9 | 7.5 | 12.0 | 23.2 | 14.7 | 28.5 | 0.0 | 36.0 | 3.1 |

## Far from the targets

Targets: 10 = 1-3, 9.5-9.9 = 3-6, 9-9.5 = 8-12, **8-9 = 15-25**, 1★ = 5-10 days per year, ½★ a few (more than the 10s), 0★ hard stops only. Group numbers are averages over the lakes in the group (n = lakes), draft4-all only.

**Rows in range** (1,195 rows = lake and species):

| Band | In range | Below | Above |
|---|---|---|---|
| 10 (1-3) | 605 | 340 | 250 |
| 9.5-9.9 (3-6) | 560 | 300 | 335 |
| 9-9.5 (8-12) | 480 | 307 | 408 |
| 8-9 (15-25) | 926 | 143 | 126 |
| 1★ (5-10) | 432 | 445 | 318 |

Only 61 of 1,195 rows have all five bands in range. In 530 rows the ½★ days are more frequent than the 10 days. 904 rows have some ½★ days and 16 have some 0★ days.

**Species far from the targets** (species averages, columns in the table above):
- **10:** above 3: walleye 4.4, flathead catfish 4.3, muskie 3.6, sauger 3.6, bullheads 3.6. Below 1: northern pike 0.1, smallmouth 0.4, rainbow trout 0.2, brook trout 0.2, brown trout 0.5, hybrid striped bass 0.3, common carp 0.1, buffalo 0.0, green sunfish 0.1, pumpkinseed 0.3, rock bass 0.8, blue catfish 0.9.
- **9.5-9.9:** above 6: striped bass 9.2, largemouth 7.8, lake trout 7.4, walleye 7.3, sauger 6.3, muskie 6.1. Below 3: northern pike 1.7, rainbow trout 2.3, brown trout 2.6, smallmouth 2.6, brook trout 2.8, common carp 2.3, buffalo 2.0, green sunfish 2.9, redear 2.9, rock bass 2.9.
- **9-9.5:** above 12: striped bass 20.7, hybrid striped bass 20.3, largemouth 16.1, white crappie 15.9, white bass 15.8, green sunfish 14.2, pumpkinseed 13.3, bullheads 13.1, common carp 12.8, muskie 12.7, lake trout 12.7. Below 8: northern pike 7.3, redear 4.9, rainbow trout 5.8, brown trout 6.6, buffalo 4.0, rock bass 7.5.
- **8-9:** above 25: white bass 27.7, lake trout 27.8, hybrid striped bass 28.0, striped bass 25.6. Below 15: flathead catfish 8.9, brown trout 11.6, rock bass 12.0, redear 14.1.
- **½★:** well above a few: common carp 24.4, flathead catfish 22.1, rock bass 14.7, buffalo 13.2, freshwater drum 12.2, bullheads 12.2, smallmouth 9.8, muskie 7.9. All other species are 4.0 or less.
- **1★ in open water:** rock bass 28.5, flathead catfish 25.1, common carp 23.2, buffalo 21.1, freshwater drum 19.0, bullheads 16.6, muskie 16.4, smallmouth 13.8 (above 10). Within 5-10: largemouth 7.5, black crappie 7.7, bluegill 8.0, walleye 6.6, channel catfish 9.4, green sunfish 9.8, pumpkinseed 8.3, rainbow trout 5.6, brown trout 5.8. Below 5: all other species.
- **0★ hard-stop days:** 16 rows have any. Lake Mead NV: rainbow trout 205 days, yellow perch 135, smallmouth 96, black crappie 33. Texas: Lake Granbury striped bass 30, Possum Kingdom striped bass 18, Lake Lewisville striped bass 16. Kansas: Kanopolis northern pike and yellow perch 13 each, Cheney northern pike 11. Species averages: rainbow trout 17.1, striped bass 3.8, yellow perch 1.6, smallmouth 1.0, northern pike 0.3, black crappie 0.2; all others 0.0.

**North vs. south** (latitude 44 or more / 38-44 / under 38):

| Species | 10 | 9.5-9.9 | 9-9.5 | 8-9 | 1★ | 0★ (south) |
|---|---|---|---|---|---|---|
| Largemouth (38 / 57 / 59 lakes) | 2.4 / 2.2 / 2.9 | 5.9 / 6.5 / 10.3 | 13.3 / 13.8 / 20.1 | 14.6 / 18.1 / 21.3 | 9.1 / 10.8 / 3.3 | 0.0 |
| Walleye (47 / 43 / 4) | 4.8 / 3.9 / 5.5 | 7.0 / 7.3 / 10.3 | 10.4 / 12.3 / 13.8 | 18.4 / 20.7 / 23.2 | 5.7 / 7.8 / 4.8 | 0.0 |
| Muskie (28 / 22 / none) | 3.8 / 3.4 / - | 5.6 / 6.8 / - | 11.7 / 13.9 / - | 16.5 / 19.8 / - | 14.5 / 18.8 / - | - |
| Black crappie (44 / 55 / 52) | 2.2 / 2.7 / 2.3 | 4.1 / 4.7 / 4.4 | 8.4 / 9.0 / 9.7 | 16.4 / 19.1 / 21.3 | 7.4 / 8.9 / 6.7 | 0.6 |
| Smallmouth (45 / 41 / 10) | 0.5 / 0.4 / 0.3 | 2.5 / 2.6 / 3.1 | 7.6 / 8.0 / 10.9 | 17.8 / 20.8 / 22.5 | 12.9 / 17.1 / 4.8 | 9.6 |
| Channel catfish (19 / 37 / 58) | 0.5 / 0.3 / 2.8 | 3.0 / 3.5 / 5.7 | 6.9 / 8.3 / 12.2 | 18.4 / 20.9 / 24.7 | 13.0 / 15.1 / 4.5 | 0.0 |
| Northern pike (47 / 43 / 2) | 0.1 / 0.0 / 0.0 | 1.5 / 1.9 / 2.6 | 7.3 / 7.3 / 6.0 | 19.0 / 19.6 / 26.0 | 2.9 / 5.3 / 8.8 | 5.7 |

**Clear vs. stained** (clarity 8 ft or more / 3-8 ft / under 3 ft):

| Species | 10 | 9-9.5 | 8-9 | 1★ |
|---|---|---|---|---|
| Largemouth (40 / 62 / 39) | 3.3 / 2.2 / 1.8 | 14.7 / 15.6 / 17.5 | 17.1 / 17.8 / 20.2 | 8.3 / 8.2 / 6.3 |
| Walleye (30 / 41 / 22) | 6.4 / 3.8 / 2.9 | 11.4 / 11.1 / 11.9 | 20.1 / 18.9 / 20.6 | 6.3 / 6.4 / 7.2 |
| Muskie (20 / 21 / 8) | 5.2 / 2.9 / 1.8 | 12.5 / 12.2 / 14.2 | 18.1 / 16.7 / 20.5 | 17.1 / 16.2 / 15.6 |
| Black crappie (40 / 59 / 41) | 3.0 / 2.3 / 1.9 | 9.9 / 8.9 / 8.1 | 18.7 / 18.2 / 20.3 | 7.4 / 8.4 / 7.3 |
| Smallmouth (42 / 32 / 14) | 0.6 / 0.4 / 0.1 | 8.3 / 7.6 / 7.8 | 19.1 / 19.1 / 21.4 | 14.0 / 14.2 / 15.2 |
| Channel catfish (18 / 45 / 40) | 5.4 / 0.9 / 0.1 | 11.0 / 9.7 / 9.5 | 21.7 / 21.8 / 23.2 | 9.0 / 9.6 / 10.2 |
| Northern pike (32 / 39 / 19) | 0.1 / 0.1 / 0.0 | 7.3 / 7.0 / 7.8 | 18.8 / 18.9 / 21.2 | 3.1 / 4.7 / 4.8 |

**Individual lakes:**
- **Most 10 days:** Lake Havasu AZ channel catfish 18.3, Lake Amistad TX channel catfish 14.3, Havasu largemouth 12.7. **Most 9-9.5 days:** Istokpoga FL largemouth 26.3, Tohopekaliga FL largemouth 25.7, Lake Livingston TX striped bass 25.
- **Most 1★ days:** Perry Lake KS flathead catfish 42.7, Lake of the Ozarks MO flathead 34.3, Lake Panorama IA common carp 32, Lake Sunapee NH rock bass 31.3, Wallenpaupack PA muskie 30.3. **Most ½★ days:** Perry flathead 40, Ozarks flathead 34.3, Panorama carp 29.7, Lake St. Clair MI smallmouth 25, Oologah OK flathead 24.3.
- **Muskie 1★ (highest):** Wallenpaupack PA 30.3, Cayuga NY 25.3, Conneaut PA 25.3, Champlain NY-VT 22.7. Lowest: Lake of the Woods 8.7, Red Lake 9.3, Vermilion 10.3.
- **Smallmouth 1★ (highest):** Conneaut PA 27, Wallenpaupack PA 26.3, Raystown PA 23, Clinton Lake IL 22.
- **8+ days (highest):** largemouth Havasu AZ 72.1, Amistad TX 64, Travis TX 63.8, Mead NV 63 (lowest Namekagon WI 31.7, Sauk MN 32, Lac Courte Oreilles WI 32). Walleye Fort Peck 57.3, Elephant Butte 57, Seneca NY 56.1 (lowest Gunflint MN 31.3, Sauk MN 32.7, Pelican WI 33.3).

## Oddities from top_days.csv

The file has 3,585 top days (3 per lake and species). Scores run from 9.07 to 10.00, median 10.00; **3,553 of the 3,585 are 9.5 or higher**, and the top rows of the file are exactly 10.00, so the "best 3 days" no longer tell the best days apart.

- **Month:** October has 1,123 of the 3,585 (31%); next are November 396, June 364 and May 356 (months 1-12: 161, 110, 172, 136, 356, 364, 139, 301, 215, 1,123, 396, 112). "Early fall" is 893 of the October days.
- **Phase against date:**
  - "Spawn" in July: 90 days (bluegill 84, largemouth 6; e.g. Mille Lacs bluegill 2022-07-13, 75°F). "Spawn" in December: 13 days (largemouth, redear, bluegill, black crappie; Florida lakes, e.g. Okeechobee largemouth 2023-12-26 at 71°F), and in January 12 days. None in August-November.
  - "Early fall" in January-March: 1 day (Wilson Lake AL smallmouth 2022-01-02, 61°F); in December: 4 days.
  - "Summer" in January-April: 3 days (Lake Mead smallmouth and white crappie, Havasu yellow perch; Mead 2022-04-30 at 79°F).
  - "Pre-spawn" in October-December: 19 days, all brook trout (14) and brown trout (5) (Sebago, Flathead, Pend Oreille, Moosehead).
  - None found: "Late fall" in March-September, "Under ice" or "Winter" in April-October.
  - New labels this round: "Winter (open water)" (60 days, mostly November and January), "Cold water" (19, all November), "Fall turnover" (17), "Fall turnover / spawn" (9).
- **Water temperatures:** range 34-89°F, median 64°F; **none at 90°F or more**. 35 top days at 85°F or more (channel catfish 17, white crappie 6, black crappie 5, largemouth 4, flathead catfish 2, bluegill 1; Amistad 6, Havasu 5, Mead 4, Whitney 4). 21 top days at 36°F or less (walleye 12, northern pike 8, rainbow trout 1; e.g. Winnebago walleye 2024-02-24 at 35°F). 31 top days at 65°F or more in December-February, all Florida lakes (largemouth 11, redear 11, bluegill 6, black crappie 3).
- **Factors:** wind in the ideal range is on 3,427 of the 3,585 top days (96%), falling pressure on 2,435. Next: Spawn water temperature 826, full-moon spawning timing 761, "Early fall" 640, cooling toward turnover 605, "Late fall" 484, overcast 325, "After turnover" 231, channel catfish night bite 213.
- **Period of the best score:** Moonset 1,490, Moonrise 1,454, Dusk 607, Dawn 34.

## Job B: fit check and calibration

**Check:** the code's settings reproduce draft4-all's results within 0.09 days/year (ok)  (from the temporary streaming copy of rating_fit.mjs, see Problems)

First block of build/sim/runs/draft4-all/calibrate.txt (the `redistribute` one; the `fill` block follows in the file):

```
timingMode redistribute: knots [[3.295,1],[3.785,1.5],[4.312,2.5],[9.046,8],[9.875,9],[10.499,9.5],[11.234,9.95],[11.534,10]]
species            lakes    10   9.5     9     8    8+    ½★    1★    0★  Oct%
largemouth-bass      154   2.3   6.6  15.9  19.2  44.0   2.9   7.6   0.0    14
black-crappie        151   2.3   4.3   8.1  19.3  34.0   2.6   7.7   0.2    15
bluegill             137   2.7   2.7   7.8  17.3  30.5   1.7   8.1   0.0    13
channel-catfish      114   1.6   4.1   8.7  23.1  37.5   3.8   9.6   0.0    15
yellow-perch         103   2.3   4.8  10.3  22.2  39.6   0.5   2.4   1.6    20
smallmouth-bass       96   0.4   2.5   7.3  19.5  29.7   9.4  14.1   1.0    18
walleye               94   4.2   7.1  10.9  19.6  41.7   1.3   6.5   0.0    13
northern-pike         92   0.0   1.7   6.3  19.3  27.3   2.0   4.2   0.3    20
muskellunge           50   3.4   5.8  11.5  18.5  39.2   7.6  16.5   0.0    16
white-crappie         38   2.5   5.5  13.9  22.3  44.3   1.4   4.6   0.0    12
white-bass            35   1.2   5.9  13.9  28.3  49.3   0.2   1.4   0.0    12
redear-sunfish        21   1.9   2.7   4.6  13.4  22.6   1.1   4.2   0.0    10
blue-catfish          18   0.8   4.8  10.6  20.9  37.2   0.5   1.8   0.0    15
striped-bass          17   1.2   8.1  19.6  26.8  55.7   0.0   0.3   3.8    12
rainbow-trout         12   0.2   2.1   5.3  14.9  22.5   0.2   5.6  17.1    20
lake-trout            12   2.5   7.3   9.7  29.9  49.4   0.0   0.0   0.0    17
brown-trout           10   0.4   2.4   5.7  12.0  20.5   0.0   5.7   0.0    27
brook-trout            7   0.1   2.8   7.4  17.4  27.8   0.0   3.2   0.0    23
flathead-catfish       7   4.1   5.3   9.1   8.4  27.0  21.5  25.5   0.0    17
hybrid-striped-bass     5   0.2   5.7  17.9  29.3  53.0   0.0   0.1   0.0    11
sauger                 3   3.4   6.3  10.0  21.4  41.2   0.1   1.9   0.0    14
freshwater-drum        3   1.3   5.3  10.8  17.6  35.0  11.4  19.7   0.0    15
common-carp            3   0.1   2.1  11.2  18.6  32.0  23.6  23.9   0.0    12
bullheads              3   3.4   5.3  11.6  16.6  36.9  11.2  17.3   0.0    11
burbot                 2   2.3   5.2   7.3  16.0  30.8   0.0   3.5   0.0    23
buffalo                2   0.0   1.7   3.7  20.0  25.3  12.3  21.7   0.0    22
green-sunfish          2   0.0   2.7  13.0  20.2  35.8   1.3   9.7   0.0    16
pumpkinseed            2   0.3   5.2  11.8  15.8  33.2   1.8   8.7   0.0    20
rock-bass              2   0.7   3.0   6.7  12.0  22.3  14.5  28.7   0.0    19
targets: 10 1-3, 9.5 3-6, 9 8-12, 8 15-25, 1★ 5-10
perfect timing, ordinary weather 9.10 (want 7.75); with the best season (activity 1.25) 9.50 (want ~8.4)
loss 0.266
```
