# Calibration run: draft2-fit

- **Label:** draft2-fit
- **Baseline:** draft1 (its saved results for the same lakes, not re-scored)
- **Lake file:** tools/rating_sim_lakes_fit.json (71 lakes ran; no problems reported)
- **Date:** 2026-10-05 (finished 22:55 UTC; the dump run took 47.6 minutes, the fit check seconds, the grid search about 5 minutes)
- **Commit:** 4f8aa5c (uncommitted changes in js/ or data/: none)
- **Years:** 2022-2024
- **Weather:** the 4 lakes that had hit the Open-Meteo daily limit (Winnipesaukee, Hopatcong, Deep Creek, Mattamuskeet) were fetched first, so all 155 lakes are now cached. Three of them (Winnipesaukee, Hopatcong, Deep Creek) are in the fit list. draft1 never ran them, so the draft1 rows below cover fewer lakes than the draft2-fit rows for the same species (e.g. largemouth 63 vs. 66).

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
const BOOST_WEIGHTS = [1, 0.8, 0.65, 0.5];
const SEASON_BOOST_SHARE = 0.7;
const SEASON_LOW_SHARE = 1;
const REFUGE_MULT = 0.75;
const SOFT_START = 5, SOFT_SCALE = 14, SOFT_CEILING = 14.17;
const PRESSURE_STEADY = 0.02;
const PRESSURE_FULL = 0.06;
const PRESSURE_FALL_BONUS = 0.25;
const PRESSURE_RISE_PENALTY = 0.3;
const PRESSURE_HIGH_INHG = 30.2;
const PRESSURE_HIGH_PENALTY = 0.15;
const WIND_IDEAL = 1.15, WIND_CALM = 0.95, WIND_STRONG_MIN = 0.8, WIND_TOO_ROUGH = 0.7;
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
const HOT_KNEE_F = 82, HOT_SLOPE = 0.5;
const MIN_DAYS = 21;
const TREND_DAYS = 7, TREND_F = 1;
```

## By species (all lakes); draft1 = baseline, draft2-fit = this run

| Species | Lakes | Version | Open days | Mean | 10 | 9.5–9.9 | 9–9.5 | 8–9 | 8+ | ½★ | 1★ | 0★ | Ice days | Ice mean |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| muskellunge | 21 | draft1 | 319.2 | 4.6 | 0.0 | 0.0 | 0.4 | 8.3 | 8.7 | 2.3 | 39.5 | 0.0 | 46.4 | 2.9 |
| muskellunge | 21 | draft2-fit | 319.2 | 5.2 | 0.0 | 0.2 | 1.7 | 15.2 | 17.1 | 0.0 | 11.3 | 0.0 | 46.4 | 3.3 |
| walleye | 34 | draft1 | 327.1 | 5.3 | 0.0 | 0.0 | 0.7 | 7.9 | 8.6 | 0.0 | 2.5 | 3.4 | 38.3 | 4.4 |
| walleye | 34 | draft2-fit | 327.1 | 6.1 | 0.0 | 0.1 | 1.3 | 17.2 | 18.6 | 0.0 | 0.1 | 0.0 | 38.3 | 5.3 |
| largemouth-bass | 63 | draft1 | 347.3 | 4.9 | 0.0 | 0.0 | 0.0 | 3.7 | 3.7 | 0.0 | 10.4 | 5.6 | 18.0 | 3.4 |
| largemouth-bass | 66 | draft2-fit | 347.4 | 6.1 | 0.0 | 0.0 | 1.1 | 25.8 | 26.9 | 0.0 | 0.1 | 0.5 | 17.8 | 4.6 |
| smallmouth-bass | 40 | draft1 | 328.4 | 4.3 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.1 | 26.3 | 8.0 | 37.0 | 3.0 |
| smallmouth-bass | 43 | draft2-fit | 329.9 | 5.5 | 0.0 | 0.0 | 0.2 | 8.3 | 8.5 | 0.0 | 0.6 | 3.0 | 35.4 | 4.1 |
| black-crappie | 62 | draft1 | 345.7 | 5.1 | 0.0 | 0.0 | 0.0 | 1.1 | 1.1 | 0.0 | 0.8 | 13.9 | 19.5 | 5.3 |
| black-crappie | 65 | draft2-fit | 345.9 | 6.5 | 0.0 | 0.0 | 1.2 | 27.2 | 28.3 | 0.0 | 0.0 | 2.0 | 19.3 | 6.4 |
| bluegill | 56 | draft1 | 345.6 | 5.4 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.6 | 6.0 | 19.6 | 4.8 |
| bluegill | 59 | draft2-fit | 345.9 | 6.8 | 0.0 | 0.0 | 2.4 | 36.0 | 38.4 | 0.0 | 0.0 | 0.6 | 19.4 | 6.2 |
| northern-pike | 33 | draft1 | 327.0 | 5.4 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.7 | 5.5 | 38.5 | 5.5 |
| northern-pike | 36 | draft2-fit | 328.9 | 6.9 | 0.0 | 0.0 | 2.6 | 42.6 | 45.2 | 0.0 | 0.0 | 0.7 | 36.5 | 7.0 |
| yellow-perch | 40 | draft1 | 329.6 | 5.5 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 12.7 | 35.9 | 5.5 |
| yellow-perch | 43 | draft2-fit | 331.0 | 6.9 | 0.0 | 0.0 | 2.0 | 44.1 | 46.1 | 0.0 | 0.0 | 4.2 | 34.4 | 6.9 |
| channel-catfish | 46 | draft1 | 353.5 | 5.1 | 0.0 | 0.0 | 0.0 | 0.1 | 0.1 | 0.0 | 18.1 | 4.9 | 11.7 | 2.8 |
| channel-catfish | 46 | draft2-fit | 353.5 | 6.4 | 0.0 | 0.1 | 0.6 | 34.4 | 35.2 | 0.0 | 0.2 | 0.0 | 11.7 | 4.0 |
| white-crappie | 19 | draft1 | 365.0 | 5.2 | 0.0 | 0.0 | 0.0 | 0.4 | 0.4 | 0.0 | 0.2 | 16.5 | 0.0 |  |
| white-crappie | 19 | draft2-fit | 365.0 | 6.6 | 0.0 | 0.0 | 1.2 | 30.3 | 31.6 | 0.0 | 0.0 | 0.0 | 0.0 |  |
| redear-sunfish | 3 | draft1 | 365.0 | 4.6 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 4.1 | 0.0 | 0.0 |  |
| redear-sunfish | 3 | draft2-fit | 365.0 | 5.8 | 0.0 | 0.0 | 1.2 | 9.9 | 11.1 | 0.0 | 0.0 | 0.0 | 0.0 |  |
| sauger | 1 | draft1 | 286.0 | 5.6 | 0.0 | 0.0 | 0.0 | 0.7 | 0.7 | 0.0 | 0.0 | 0.0 | 79.0 | 5.7 |
| sauger | 1 | draft2-fit | 286.0 | 6.7 | 0.0 | 0.0 | 1.7 | 25.3 | 27.0 | 0.0 | 0.0 | 0.0 | 79.0 | 6.8 |
| white-bass | 18 | draft1 | 363.2 | 5.2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.3 | 2.0 | 1.9 | 4.2 |
| white-bass | 18 | draft2-fit | 363.2 | 6.4 | 0.0 | 0.0 | 0.7 | 20.9 | 21.6 | 0.0 | 0.0 | 0.0 | 1.9 | 5.4 |
| blue-catfish | 10 | draft1 | 365.0 | 5.1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.1 | 2.0 | 0.0 |  |
| blue-catfish | 10 | draft2-fit | 365.0 | 6.3 | 0.0 | 0.1 | 0.9 | 19.2 | 20.3 | 0.0 | 0.0 | 0.0 | 0.0 |  |
| striped-bass | 9 | draft1 | 365.0 | 4.4 | 0.0 | 0.0 | 0.0 | 0.5 | 0.5 | 0.0 | 6.0 | 18.4 | 0.0 |  |
| striped-bass | 9 | draft2-fit | 365.0 | 5.6 | 0.0 | 0.0 | 0.1 | 8.9 | 9.1 | 0.0 | 0.0 | 4.2 | 0.0 |  |
| rainbow-trout | 7 | draft1 | 335.9 | 4.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 93.2 | 29.3 | 5.5 |
| rainbow-trout | 7 | draft2-fit | 335.9 | 6.1 | 0.0 | 0.0 | 0.0 | 18.0 | 18.0 | 0.0 | 0.0 | 29.3 | 29.3 | 6.8 |
| brown-trout | 3 | draft1 | 303.7 | 4.7 | 0.0 | 0.0 | 0.0 | 0.2 | 0.2 | 0.0 | 1.1 | 20.9 | 61.7 | 3.7 |
| brown-trout | 3 | draft2-fit | 303.7 | 6.2 | 0.0 | 0.0 | 0.2 | 14.2 | 14.4 | 0.0 | 0.0 | 0.0 | 61.7 | 5.0 |
| lake-trout | 3 | draft1 | 303.7 | 5.3 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 61.7 | 5.3 |
| lake-trout | 3 | draft2-fit | 303.7 | 6.8 | 0.0 | 0.0 | 0.6 | 22.0 | 22.6 | 0.0 | 0.0 | 0.0 | 61.7 | 6.7 |
| brook-trout | 3 | draft1 | 303.7 | 4.3 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 59.7 | 61.7 | 5.4 |
| brook-trout | 3 | draft2-fit | 303.7 | 6.6 | 0.0 | 0.0 | 0.1 | 20.9 | 21.0 | 0.0 | 0.0 | 0.0 | 61.7 | 6.7 |

## Far from the targets

Targets: 10 = 1-3, 9.5-9.9 = 3-6, 9-9.5 = 8-12, 8-9 = 15-25, 1★ = 5-10 days per year, ½★ a few, 0★ hard stops only. Numbers are open-water days per year, averaged over the lakes in each group (n = lakes).

- **10s and 9.5-9.9:** no lake and species has a 10 day (max 0.0). The most 9.5-9.9 days on any row is 1.7 per year; no row reaches 3. Species averages are 0.0-0.2 for both.
- **9-9.5:** no row reaches 8 days (max 6.0). Species averages run 0.0-2.6 (pike 2.6, bluegill 2.4, yellow perch 2.0, muskie 1.7).
- **8-9 and 8+:** 111 of 489 rows have 8+ between 15 and 25 days. 303 are over 25 (max 64.4) and 75 are under 15.
  - Over 25 (species average): northern pike 45.2, yellow perch 46.1, bluegill 38.4, channel catfish 35.2, white crappie 31.6, black crappie 28.3, sauger 27.0, largemouth 26.9.
  - In 15-25: walleye 18.6, muskie 17.1, white bass 21.6, blue catfish 20.3, lake trout 22.6, brook trout 21.0, rainbow trout 18.0.
  - Under 15: smallmouth 8.5, striped bass 9.1, redear sunfish 11.1, brown trout 14.4.
- **1★ in open water (draft1 → draft2-fit):** muskie is the only species above 1: 39.5 → 11.3 days (21 lakes). Pennsylvania/New York lakes are highest (Wallenpaupack 22, Conneaut 20, Raystown 17.7, Oneida 15.3); lowest are Lake of the Woods 3.3, Leech 4.7, Vermilion 5.7. Smallmouth 26.3 → 0.6, channel catfish 18.1 → 0.2, largemouth 10.4 → 0.1. Every other species is 0.0-0.2.
- **½★:** 0.0 for every species in draft2-fit (draft1: 2.3 for muskie, 0.0-0.1 for the rest).
- **0★ hard-stop days (draft2-fit):**
  - Concentrated in Lake Mead NV: rainbow trout 205, yellow perch 155, smallmouth 127, black crappie 108, largemouth 36, bluegill 36.
  - Others: Lake Texoma striped bass 38, Milford Lake KS pike 25 and perch 25, Lake Fork TX black crappie 14.
  - Species averages: rainbow trout 29.3, striped bass 4.2, yellow perch 4.2, smallmouth 3.0, black crappie 2.0; all others 0.7 or less.
  - draft1 was higher: rainbow trout 93.2, striped bass 18.4, white crappie 16.5, black crappie 13.9, yellow perch 12.7.
- **North vs. south (draft2-fit, 8+ per year, lat 44+ / 38-44 / under 38):** largemouth 24.3 / 25.2 / 29.4; black crappie 24.6 / 28.5 / 30.1; walleye 21.0 / 16.3 / 20.7 (2 southern lakes); smallmouth 9.9 / 7.9 / 6.4; northern pike 42.4 / 47.4 / 38.6 (1 lake); muskie 17.7 / 16.6 / none.
  - 0★ in the south (under 38): largemouth 1.3, black crappie 4.5, smallmouth 21.2 (6 lakes). North and mid-latitude groups are 0.0-1.2.
- **Clear vs. stained (draft2-fit, 8+ per year; clear = 8 ft or more, mid = 3-8 ft, stained = under 3 ft):** largemouth 26.1 / 26.3 / 28.1; walleye 21.7 / 16.5 / 16.2 (4 stained lakes); muskie 19.2 / 15.0 / 15.9 (2 stained lakes); black crappie 29.9 / 26.3 / 26.7; smallmouth 8.9 / 9.2 / 8.0; pike 44.5 / 45.0 / 46.8. Muskie 1★: 11.3 / 11.3 / 11.8.
- **Most and fewest 8+ days:**
  - Largemouth: highest Elephant Butte NM 36.7, Toledo Bend 34.7, Lake Marion SC 34.3, Ouachita 33.7; lowest Chautauqua 18.7, Houghton 20.4, Vermilion 21.
  - Walleye: highest Fort Peck 33.6, Charlevoix 27.4, Torch 26.6; lowest Wallenpaupack 10, Raystown 10.7, Chautauqua 11.3.
  - Smallmouth: highest Charlevoix 14.6, Leech 14.3, Winnebago 14, Lake of the Woods 14; lowest Pend Oreille 3.3, Roosevelt 3.3, Chautauqua 3.7.
- **Mean score:** draft2-fit species means are 5.2-6.9 (draft1 4.0-5.6).

## Oddities from top_days.csv

The file has 1,467 top days (3 per lake and species): scores 8.26-9.84, median 9.12; 1,054 are 9.0 or higher and 40 are 9.5 or higher.

- **Month of the top days:** 509 (35%) fall in October (months 1-12: 51, 100, 117, 66, 96, 71, 33, 53, 95, 509, 203, 73). 469 of those are "Early fall"; "Early fall" is 651 of the 1,467 top days.
- **Phase against date.** Labels that fall outside the usual months:
  - "Early fall" in January-March, 10 days (Okeechobee, Tohopekaliga, Sam Rayburn, Eufaula; largemouth, crappie, catfish; e.g. Okeechobee largemouth 2022-01-02 at 78°F), and in December, 9 days (Okeechobee, Havasu, Tohopekaliga, Seminole; e.g. Okeechobee largemouth 2023-12-26 at 71°F).
  - "Spawn" in July, 31 days, all bluegill (e.g. Mille Lacs 2023-07-03, 77°F). None in August or later.
  - "Pre-spawn" in October-December, 11 days, all brook and brown trout (Moosehead, Pend Oreille, Flaming Gorge).
  - None found: "Late fall" in March-September, "Summer" in January-April, "Under ice" or "Winter" in April-October.
- **Water temperatures:** range 34-94°F, median 60°F.
  - Hottest: Lake Havasu has 6 top days at 90°F or more (channel catfish, largemouth, white crappie) and Lake Mead 1 at 94°F (channel catfish 2024-08-04); 18 top days at 85°F or more in all.
  - Coldest: 4 black crappie top days at 36°F or less (Oneida 2022-12-22, Vieux Desert, Spirit Lake, Deep Creek).
  - Warm water in winter: 20 top days at 65°F or more in December-February, 11 at Okeechobee and 7 at Tohopekaliga.
- **Highest scores:** channel catfish "Summer" at 82-84°F on 2022-08-27, 2023-08-16 and 2023-09-15 (Ouachita 9.84, Powell 9.83, Bull Shoals 9.79, Oahe 9.74), and muskie "Late fall" on 2022-11-08 at Vermilion and Vieux Desert (9.71).
- **Factors:** wind in the ideal range is on 1,444 of the 1,467 top days, falling pressure on 1,062 and "Early fall" water on 651. Next: cooling toward turnover 279, pre-spawn 241, late fall 198, spawn 188, full-moon spawning timing 179, overcast 137. No single factor is on every top day, but wind in the ideal range is on nearly all.
- **Period of the best score:** Moonset 557, Moonrise 446, Dusk 431, Dawn 33.

## Job A: fit check and grid search

**Check:** the code's settings reproduce draft2-fit's results within 0.07 days/year (ok)

Top 2 results of `rating_fit.mjs draft2-fit --grid` (full output: build/sim/runs/draft2-fit/grid.txt). For reference, the run's own settings (the constants above) score loss 1.762.

### Result 1

```
loss 1.184  {"shares":{"twilight":0.35,"period":0.3,"phase":0.35},"anchors":{"start":5,"top":14.5},"curve":{"start":5,"scale":43.727,"ceiling":30.451},"boostWeights":[1,0.9,0.8,0.7],"seasonBoostShare":0.7,"seasonLowShare":1}
  perfect timing, ordinary weather 7.75 (want 7.75); with the best season (activity 1.25) 8.64 (want ~8.4)
species            lakes    10   9.5     9     8    8+    ½★    1★    0★
largemouth-bass       66   0.0   0.7   4.8  24.2  29.8   0.0   0.3   0.6
black-crappie         65   0.1   0.9   4.1  27.8  32.9   0.0   0.0   2.0
bluegill              59   0.3   1.9   5.5  34.4  42.2   0.0   0.0   0.6
channel-catfish       46   0.2   0.3   5.3  33.8  39.7   0.0   0.7   0.0
smallmouth-bass       43   0.0   0.2   1.0   8.7   9.9   0.0   1.8   3.0
yellow-perch          43   0.2   1.4   4.5  44.0  50.2   0.0   0.0   4.2
northern-pike         36   0.0   1.9   6.2  42.5  50.6   0.0   0.0   0.7
walleye               34   0.2   1.1   2.5  18.6  22.4   0.0   0.2   0.0
muskellunge           21   0.7   1.1   3.1  14.0  18.9   0.0  13.6   0.0
white-crappie         19   0.0   0.9   3.7  32.9  37.6   0.0   0.0   0.0
white-bass            18   0.0   0.6   3.1  21.3  24.9   0.0   0.0   0.0
blue-catfish          10   0.2   0.6   2.1  20.1  23.0   0.0   0.0   0.0
striped-bass           9   0.0   0.1   0.4   9.6  10.2   0.0   0.0   4.2
rainbow-trout          7   0.0   0.0   2.1  17.9  20.0   0.0   0.0  29.3
redear-sunfish         3   0.4   0.7   1.6   9.3  12.0   0.0   0.1   0.0
brown-trout            3   0.0   0.3   2.3  14.8  17.4   0.0   0.0   0.0
lake-trout             3   0.0   0.3   4.7  18.6  23.6   0.0   0.0   0.0
brook-trout            3   0.0   0.0   4.1  19.6  23.7   0.0   0.0   0.0
sauger                 1   0.3   1.0   4.0  27.3  32.7   0.0   0.0   0.0
targets: 10 1-3, 9.5 3-6, 9 8-12, 8 15-25, 1★ 5-10
```

### Result 2

```
loss 1.229  {"shares":{"twilight":0.35,"period":0.3,"phase":0.35},"anchors":{"start":5,"top":14.5},"curve":{"start":5,"scale":43.727,"ceiling":30.451},"boostWeights":[1,0.9,0.8,0.7],"seasonBoostShare":0.7,"seasonLowShare":0.8}
  perfect timing, ordinary weather 7.75 (want 7.75); with the best season (activity 1.25) 8.64 (want ~8.4)
species            lakes    10   9.5     9     8    8+    ½★    1★    0★
largemouth-bass       66   0.0   0.7   4.8  24.8  30.3   0.0   0.0   0.6
black-crappie         65   0.1   0.9   4.1  28.1  33.2   0.0   0.0   2.0
bluegill              59   0.3   1.9   5.6  35.1  42.9   0.0   0.0   0.6
channel-catfish       46   0.2   0.3   5.3  34.3  40.2   0.0   0.0   0.0
smallmouth-bass       43   0.0   0.2   1.0   8.7   9.9   0.0   0.1   3.0
yellow-perch          43   0.2   1.4   4.5  44.1  50.3   0.0   0.0   4.2
northern-pike         36   0.0   1.9   6.2  43.1  51.1   0.0   0.0   0.7
walleye               34   0.2   1.1   2.5  18.9  22.7   0.0   0.0   0.0
muskellunge           21   0.7   1.1   3.1  14.0  18.9   0.0   2.7   0.0
white-crappie         19   0.0   0.9   3.7  33.1  37.8   0.0   0.0   0.0
white-bass            18   0.0   0.6   3.1  21.3  24.9   0.0   0.0   0.0
blue-catfish          10   0.2   0.6   2.1  20.1  23.0   0.0   0.0   0.0
striped-bass           9   0.0   0.1   0.4   9.6  10.2   0.0   0.0   4.2
rainbow-trout          7   0.0   0.0   2.1  19.3  21.5   0.0   0.0  29.3
redear-sunfish         3   0.4   0.7   1.6   9.4  12.1   0.0   0.0   0.0
brown-trout            3   0.0   0.3   2.8  15.0  18.1   0.0   0.0   0.0
lake-trout             3   0.0   0.3   4.7  20.7  25.7   0.0   0.0   0.0
brook-trout            3   0.0   0.0   4.1  20.8  24.9   0.0   0.0   0.0
sauger                 1   0.3   1.0   4.3  28.0  33.7   0.0   0.0   0.0
targets: 10 1-3, 9.5 3-6, 9 8-12, 8 15-25, 1★ 5-10
```
