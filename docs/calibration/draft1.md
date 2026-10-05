# Calibration run: draft1 (and v1.11)

- Labels: v1.11 (the old rating, commit f6710b2) and draft1 (commit bdbe358), scored in one run
- Lakes: 151 of tools/rating_sim_lakes_all.json (4 hit the Open-Meteo daily limit); years 2022-2024
- draft1 settings: BOOST_WEIGHTS [1, 0.8, 0.65, 0.5], SEASON_BOOST_SHARE 0.7, top compression from 5 (scale 14, ceiling 14.17), solunar pulled toward 5.5 by lunar sensitivity
- Findings (main chat): draft1 far too stingy (best day anywhere 9.41); the curve anchor (solunar 10) is never reached in practice (best solunar ~8.6-8.8); low lunar sensitivity caps pike/perch/catfish/trout; 0-star days come from the estimate running too hot at desert/southern lakes and from hard stops in lakes with cool deep water; muskie 1-star days rise from ~20/yr (far north) to ~55/yr (PA) with open-water winter days.

## By species (all lakes); old = v1.11, new = draft1

| Species | Lakes | Version | Open days | Mean | 10 | 9.5–9.9 | 9–9.5 | 8–9 | 8+ | ½★ | 1★ | 0★ | Ice days | Ice mean |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| muskellunge | 50 | old | 309.8 | 5.4 | 23.0 | 5.9 | 7.5 | 19.0 | 55.4 | 1.3 | 30.9 | 0.0 | 55.7 | 3.1 |
| muskellunge | 50 | new | 309.8 | 4.6 | 0.0 | 0.0 | 0.2 | 8.1 | 8.4 | 2.1 | 37.3 | 0.0 | 55.7 | 2.9 |
| walleye | 91 | old | 320.4 | 6.2 | 27.4 | 6.6 | 8.8 | 23.2 | 66.1 | 2.5 | 1.5 | 0.0 | 45.0 | 5.1 |
| walleye | 91 | new | 320.4 | 5.3 | 0.0 | 0.0 | 0.7 | 7.8 | 8.5 | 0.0 | 2.5 | 2.5 | 45.0 | 4.5 |
| largemouth-bass | 138 | old | 339.5 | 5.7 | 17.0 | 5.9 | 6.7 | 19.5 | 49.1 | 4.1 | 7.5 | 0.0 | 25.7 | 3.7 |
| largemouth-bass | 138 | new | 339.5 | 4.9 | 0.0 | 0.0 | 0.0 | 3.7 | 3.7 | 0.0 | 10.5 | 4.1 | 25.7 | 3.4 |
| smallmouth-bass | 89 | old | 321.4 | 5.0 | 2.3 | 1.9 | 3.1 | 11.7 | 19.1 | 3.9 | 21.7 | 0.0 | 44.0 | 3.3 |
| smallmouth-bass | 89 | new | 321.4 | 4.4 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.1 | 25.7 | 3.8 | 44.0 | 3.0 |
| black-crappie | 141 | old | 337.2 | 6.0 | 13.1 | 5.7 | 8.7 | 26.8 | 54.3 | 10.7 | 0.6 | 0.0 | 28.1 | 6.1 |
| black-crappie | 141 | new | 337.2 | 5.1 | 0.0 | 0.0 | 0.0 | 1.2 | 1.2 | 0.0 | 0.8 | 10.7 | 28.1 | 5.3 |
| bluegill | 130 | old | 335.9 | 6.1 | 6.4 | 4.2 | 6.9 | 23.0 | 40.4 | 4.2 | 0.5 | 0.0 | 29.4 | 5.1 |
| bluegill | 130 | new | 335.9 | 5.4 | 0.0 | 0.0 | 0.0 | 0.1 | 0.1 | 0.0 | 0.7 | 4.2 | 29.4 | 4.8 |
| northern-pike | 84 | old | 317.2 | 6.3 | 1.3 | 3.4 | 5.7 | 25.8 | 36.3 | 5.0 | 0.4 | 0.0 | 48.3 | 6.4 |
| northern-pike | 84 | new | 317.2 | 5.4 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.6 | 5.0 | 48.3 | 5.5 |
| yellow-perch | 95 | old | 320.2 | 6.3 | 0.0 | 0.0 | 1.1 | 15.1 | 16.3 | 7.9 | 0.0 | 0.0 | 45.3 | 6.1 |
| yellow-perch | 95 | new | 320.2 | 5.5 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 7.9 | 45.3 | 5.5 |
| channel-catfish | 103 | old | 347.7 | 5.9 | 7.1 | 5.4 | 8.3 | 23.7 | 44.5 | 2.9 | 13.7 | 0.0 | 17.5 | 2.9 |
| channel-catfish | 103 | new | 347.7 | 5.1 | 0.0 | 0.0 | 0.0 | 0.1 | 0.1 | 0.0 | 19.1 | 2.9 | 17.5 | 2.8 |
| sauger | 1 | old | 286.0 | 6.8 | 19.7 | 5.0 | 15.3 | 27.7 | 67.7 | 0.0 | 0.0 | 0.0 | 79.0 | 7.1 |
| sauger | 1 | new | 286.0 | 5.6 | 0.0 | 0.0 | 0.0 | 0.7 | 0.7 | 0.0 | 0.0 | 0.0 | 79.0 | 5.7 |
| white-bass | 29 | old | 363.1 | 6.0 | 7.2 | 4.3 | 7.3 | 23.4 | 42.2 | 3.3 | 0.2 | 0.0 | 2.0 | 4.4 |
| white-bass | 29 | new | 363.1 | 5.2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.2 | 3.3 | 2.0 | 4.1 |
| white-crappie | 34 | old | 365.0 | 6.1 | 11.5 | 6.4 | 10.9 | 34.5 | 63.3 | 19.6 | 0.1 | 0.0 | 0.0 |  |
| white-crappie | 34 | new | 365.0 | 5.2 | 0.0 | 0.0 | 0.0 | 0.4 | 0.4 | 0.0 | 0.3 | 19.6 | 0.0 |  |
| blue-catfish | 14 | old | 365.0 | 5.6 | 1.7 | 1.5 | 4.8 | 17.0 | 25.0 | 5.7 | 0.0 | 0.0 | 0.0 |  |
| blue-catfish | 14 | new | 365.0 | 5.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.1 | 5.7 | 0.0 |  |
| redear-sunfish | 7 | old | 365.0 | 5.2 | 3.0 | 1.1 | 3.1 | 10.8 | 17.9 | 0.0 | 1.5 | 0.0 | 0.0 |  |
| redear-sunfish | 7 | new | 365.0 | 4.7 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 2.3 | 0.0 | 0.0 |  |
| striped-bass | 13 | old | 365.0 | 4.9 | 7.6 | 5.3 | 6.2 | 15.8 | 34.8 | 29.6 | 3.9 | 0.0 | 0.0 |  |
| striped-bass | 13 | new | 365.0 | 4.3 | 0.0 | 0.0 | 0.0 | 0.5 | 0.5 | 0.0 | 5.4 | 29.6 | 0.0 |  |
| rainbow-trout | 9 | old | 338.7 | 5.0 | 0.1 | 1.0 | 2.0 | 10.5 | 13.5 | 82.7 | 0.0 | 0.0 | 26.4 | 6.2 |
| rainbow-trout | 9 | new | 338.7 | 4.2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 82.7 | 26.4 | 5.5 |
| brown-trout | 5 | old | 321.6 | 5.6 | 7.5 | 3.1 | 5.3 | 19.7 | 35.6 | 17.5 | 0.4 | 0.0 | 43.6 | 4.1 |
| brown-trout | 5 | new | 321.6 | 4.7 | 0.0 | 0.0 | 0.0 | 0.2 | 0.2 | 0.0 | 1.2 | 17.5 | 43.6 | 3.7 |
| lake-trout | 5 | old | 321.6 | 5.9 | 3.6 | 3.2 | 4.1 | 15.5 | 26.4 | 0.0 | 0.0 | 0.0 | 43.6 | 5.8 |
| lake-trout | 5 | new | 321.6 | 5.3 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 43.6 | 5.3 |
| brook-trout | 5 | old | 321.6 | 5.2 | 1.1 | 4.1 | 4.5 | 16.4 | 26.2 | 63.4 | 0.0 | 0.0 | 43.6 | 6.1 |
| brook-trout | 5 | new | 321.6 | 4.3 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 63.4 | 43.6 | 5.4 |

