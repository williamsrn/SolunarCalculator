# Calibration runs: draft6-all to draft11-all

- **Run:** 2026-10-07, in the main chat, with the faster simulation (7 min first run, 3 min cached).
  Lakes: `tools/rating_sim_lakes_all.json` (178). Years 2022-2024. With dumps; fit check ok (0.06
  days/year) for both.
- **draft6 changed** (from draft5):
  - pike new/full moon weights 0.8 → 1.0
  - no after-turnover ×1.10 for trout (lake, brown, brook)
  - striper breakout fades out 6-12°F below the turnover temperature
  - first night/dawn fix (night factor faded by the dawn/dusk credit)
- **draft7 changed:** night factor = darkness (sun height: civil to 5%, nautical 50%, astronomical
  100%) × (1 − dawn/dusk credit); moonlight × darkness.
- **Curve:** unchanged (`CURVE_KNOTS` from draft5). Distance from targets 0.223; a refit would give
  0.220, not worth it.

## draft7-all with the current curve

Days per year per lake. Targets: 10 1-3, 9.5-9.9 3-6, 9-9.5 8-12, 8-9 15-25, 1★ about 5-10.

```
species            lakes    10   9.5     9     8    8+    ½★    1★    0★  Oct%
largemouth-bass      154   2.0   5.9  14.6  19.0  41.4   3.0   8.2   0.0    13
black-crappie        152   2.5   3.8   6.6  20.8  33.7   1.9   6.3   0.0    14
bluegill             138   2.1   3.0   7.6  18.1  30.8   0.7   6.5   0.0    13
channel-catfish      114   0.0   2.5  11.7  19.3  33.5   4.2  10.9   0.0    13
yellow-perch         105   3.2   5.8  10.1  25.3  44.3   0.5   1.9   0.1    16
smallmouth-bass       97   0.5   2.4   7.8  17.9  28.6   9.1  14.8   0.0    16
walleye               95   2.2   4.7   9.0  18.1  33.9   4.6   9.4   0.0    14
northern-pike         94   1.2   5.6  11.3  22.3  40.5   2.2   5.0   0.1    15
muskellunge           50   2.1   6.0  10.8  18.5  37.3   5.1  13.9   0.0    15
white-crappie         38   2.6   4.4  12.6  23.5  43.1   1.2   4.6   0.0    12
white-bass            35   1.3   5.2  16.0  25.6  48.0   0.3   1.7   0.0    12
redear-sunfish        21   1.5   2.3   4.7  14.6  23.2   0.7   4.7   0.0    12
blue-catfish          18   1.0   5.1  12.5  21.9  40.4   0.4   2.1   0.0    15
striped-bass          17   1.2   7.0  18.6  27.1  54.0   0.0   0.5   1.3    13
lake-trout            13   1.7   9.1  13.7  28.7  53.2   0.0   0.0   0.0    16
rainbow-trout         12   0.4   2.7   6.4  15.0  24.5   0.1   3.7   0.0    20
brown-trout           11   0.3   2.5   5.3  10.0  18.2   0.0   1.8   0.0    33
brook-trout            7   0.5   3.4   8.1  16.5  28.6   0.1   1.5   0.0    25
flathead-catfish       7   0.0   2.6  10.0   4.4  17.0  29.4  28.0   0.0    18
hybrid-striped-bass     5   0.4   4.4  19.7  25.9  50.3   0.1   0.4   0.0    11
sauger                 4   3.3   4.8   7.3  19.0  34.4   0.7   3.3   0.0    18
freshwater-drum        4   0.5   2.8   8.1  19.2  30.6   8.2  19.1   0.0    14
bullheads              4   0.0   2.4  12.2  15.2  29.8   6.3  14.3   0.0     8
common-carp            3   0.1   1.3   8.6  19.9  29.9  15.2  24.0   0.0     9
rock-bass              3   0.0   1.6   4.8  13.0  19.3  11.3  26.6   0.0    20
pumpkinseed            3   0.4   4.4  10.7  17.0  32.6   0.0   5.8   0.0    20
burbot                 2   0.7   4.2   8.2  15.2  28.2   0.0   2.0   0.0    24
buffalo                2   0.0   1.3   5.2  18.0  24.5   9.7  20.7   0.0    20
```

## Findings

- **Pike** is in every target band now (draft5: 0.1 / 1.9 / 6.2 / 19.9).
- **Lake trout** 9.5s 10.2 → 9.1; **stripers** barely moved. Their extra top days come from
  year-round open water in the south and the 0.6 moon-sensitivity floor; left for research.
- **Channel and flathead catfish** lost their 10s: those came from a moon window at dusk getting
  the full dusk credit and the full night bonus at once. The user declined a new "night as prime
  time" factor; revisit with research or creel data.
- **Walleye and muskie 10s** about 2.1-2.2 (draft5 refit: 3.3-3.4), still in target.

## draft8-all and draft9-all

- **draft8:** the night bite counts in the timing for night feeders (night value above 1:
  (night − 1) / 0.5 of a dusk × darkness, the higher of that and the dawn/dusk credit); no night
  multiplier for them. Majors 0.8 → 0.9 for muskie, walleye, channel and flathead catfish,
  bullheads.
- **draft9:** `light.nightNeedsClearWater: false` for catfish, bullheads and burbot (no clarity
  scaling of their night bite).
- Fit check ok (0.04). Distance from targets 0.195 (refit 0.198: none needed).

```
species            lakes    10   9.5     9     8    8+    ½★    1★    0★  Oct%
largemouth-bass      154   2.0   5.9  14.6  19.0  41.4   3.0   8.2   0.0    13
black-crappie        152   2.5   3.8   6.6  20.8  33.7   1.8   6.1   0.0    14
bluegill             138   2.1   3.0   7.6  18.1  30.8   0.7   6.5   0.0    13
channel-catfish      114   0.0   2.5  11.7  19.3  33.4   3.9  10.5   0.0    13
yellow-perch         105   3.2   5.8  10.1  25.3  44.3   0.5   1.9   0.1    16
smallmouth-bass       97   0.5   2.4   7.8  17.9  28.6   9.1  14.8   0.0    16
walleye               95   2.2   4.7   9.0  18.8  34.7   4.3   8.7   0.0    14
northern-pike         94   1.2   5.6  11.3  22.3  40.5   2.2   5.0   0.1    15
muskellunge           50   2.1   6.0  10.8  18.5  37.4   4.7  12.2   0.0    15
white-crappie         38   2.6   4.4  12.6  23.5  43.1   1.2   4.6   0.0    12
white-bass            35   1.3   5.2  16.0  25.6  48.0   0.3   1.7   0.0    12
redear-sunfish        21   1.5   2.3   4.7  14.6  23.2   0.7   4.7   0.0    12
blue-catfish          18   1.0   5.1  12.5  21.9  40.4   0.4   2.1   0.0    15
striped-bass          17   1.2   7.0  18.6  27.1  54.0   0.0   0.5   1.3    13
lake-trout            13   1.7   9.1  13.7  28.7  53.2   0.0   0.0   0.0    16
rainbow-trout         12   0.4   2.7   6.4  15.0  24.5   0.1   3.7   0.0    20
brown-trout           11   0.3   2.5   5.3  10.0  18.2   0.0   1.7   0.0    33
brook-trout            7   0.5   3.4   8.1  16.5  28.6   0.1   1.5   0.0    25
flathead-catfish       7   0.0   2.6  10.0   7.7  20.3  28.6  21.9   0.0    15
hybrid-striped-bass     5   0.4   4.4  19.7  25.9  50.3   0.1   0.4   0.0    11
sauger                 4   3.3   4.8   7.3  19.0  34.4   0.6   2.9   0.0    18
freshwater-drum        4   0.5   2.8   8.1  19.2  30.6   8.2  19.1   0.0    14
bullheads              4   0.0   2.4  12.2  15.4  30.0   6.3  13.3   0.0     8
common-carp            3   0.1   1.3   8.6  19.9  29.9  15.2  24.0   0.0     9
rock-bass              3   0.0   1.6   4.8  12.9  19.2  11.3  26.6   0.0    20
pumpkinseed            3   0.4   4.4  10.7  17.0  32.6   0.0   5.8   0.0    20
burbot                 2   0.7   4.2   8.2  15.5  28.5   0.0   1.3   0.0    23
buffalo                2   0.0   1.3   5.2  18.0  24.5   9.7  20.7   0.0    20
```

- Quiet days rose with the majors: muskie 1★ 13.9 → 12.2, flathead 1★ 28 → 22, walleye 1★ 9.4 → 8.7.
  Top bands unchanged (the best days are still minors at dusk).
- Flathead 8-9 days 4.4 → 7.7. Channel catfish unchanged: nights reach about 8; at dusk their
  conditions top out around ×1.12 (a 10 needs about ×1.2).

## draft10-all and draft11-all (catfish)

- **draft10:** pressure sensitivity 0.4 for channel, blue and flathead catfish. Blue in target
  (1.7 / 5.0 / 10.6 / 22.2, lows unchanged); channel 0.4 / 2.7 / 8.9 / 18.3 with more low days
  (1★ 10.5 → 11.7); flathead 1★ 21.9 → 28.4.
- **draft11:** blue kept at 0.4; channel and flathead back to 0.15; channel `ratingStretch` 1.06
  (fitted on the draft9 dump: 1.04 0.1/4.1, 1.06 0.2/4.8, 1.08 0.4/6.2, 1.10 0.6/7.2, 1.12 0.8/8.2
  for 10 / 9.5-9.9). Channel 0.2 / 4.8 / 11.4 / 19.7, lows unchanged. Fit check ok (0.04).
  Distance from targets 0.185.
