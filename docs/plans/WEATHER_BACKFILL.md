# Handoff: weather backfill, 2000-2021 and 2025, for every lake

**For a separate chat.** The job is to download more archive weather from Open-Meteo for the
lakes below, **slowly, over several days, without ever hitting their request limit**, and save it
on this machine. Don't change app code (`js/`, `data/`) or the existing tools, and don't touch
any existing cached weather file. Don't commit; the user commits. The tuning and any use of
this data happens in the main chat.

## What and why

The rating simulation (`tools/rating_sim.mjs`) scores every day of 2022-2024 on a list of lakes
using Open-Meteo archive weather cached in `build/sim/`. The user wants the same weather for
**2000 through 2025** so ratings can be tested over many more years. The cache already holds
**2021-07-01 through 2025-01-02** for all 155 lakes, so only the gaps are needed:

| Gap | Dates | Days |
|---|---|---|
| 2000 | 2000-01-01 to 2000-12-31 | 366 |
| 2001 | 2001-01-01 to 2001-12-31 | 365 |
| 2002 | 2002-01-01 to 2002-12-31 | 365 |
| 2003 | 2003-01-01 to 2003-12-31 | 365 |
| 2004 | 2004-01-01 to 2004-12-31 | 366 |
| 2005 | 2005-01-01 to 2005-12-31 | 365 |
| 2006 | 2006-01-01 to 2006-12-31 | 365 |
| 2007 | 2007-01-01 to 2007-12-31 | 365 |
| 2008 | 2008-01-01 to 2008-12-31 | 366 |
| 2009 | 2009-01-01 to 2009-12-31 | 365 |
| 2010 | 2010-01-01 to 2010-12-31 | 365 |
| 2011 | 2011-01-01 to 2011-12-31 | 365 |
| 2012 | 2012-01-01 to 2012-12-31 | 366 |
| 2013 | 2013-01-01 to 2013-12-31 | 365 |
| 2014 | 2014-01-01 to 2014-12-31 | 365 |
| 2015 | 2015-01-01 to 2015-12-31 | 365 |
| 2016 | 2016-01-01 to 2016-12-31 | 366 |
| 2017 | 2017-01-01 to 2017-12-31 | 365 |
| 2018 | 2018-01-01 to 2018-12-31 | 365 |
| 2019 | 2019-01-01 to 2019-12-31 | 365 |
| 2020 | 2020-01-01 to 2020-12-31 | 366 |
| 2021 (part) | 2021-01-01 to 2021-06-30 | 181 |
| 2025 (part) | 2025-01-03 to 2025-12-31 | 363 |
| **Total per lake** | | **8215** |

That is 23 files per lake (2000-2020 one per year, plus 2021 January-June, plus 2025 from
January 3), **155 lakes x 23 = 3,565 files**. Do not re-download 2021-07 to 2025-01-02.

## The limits, and the plan to stay under them

Open-Meteo's free archive API (non-commercial) allows **600 "calls" a minute, 5,000 an hour,
10,000 a day, 300,000 a month**. One request is not one call: a request for more than about
2 weeks of data counts as several. Estimated cost (the user's earlier test matched this; it is an
inference from their pricing page, not a documented formula):

```
calls per request = (days requested / 14) x (variables / 10)     we ask for 7 variables
one full year (365 days)            ~ 18 calls
one lake, all 23 files (8215 days)  ~ 411 calls
all 155 lakes                       ~ 63,666 calls  (about 8.0 days at 8,000 a day)
```

The server tells you when a limit is hit; the replies seen so far were:

- `Hourly API request limit exceeded. Please try again in the next hour.`
- `Daily API request limit exceeded. Please try again tomorrow.`

Plan (these are rules, not suggestions):

1. **One request at a time.** Never run two fetches in parallel. Wait **at least 10 seconds**
   between requests.
2. **Daily budget: stop for the day after about 8,000 estimated calls** (about 440 full-year
   requests, roughly 19 lakes). That leaves a margin under the 10,000 limit. The user may also be
   using the API for other things.
3. **Hourly budget: no more than about 4,000 estimated calls in any rolling hour.** At one
   18-call request every 10-15 seconds that is not reached, but count it anyway.
4. **On any limit error, stop at once. Do not retry in a loop.** Write nothing for that request.
   - Hourly error: wait 65 minutes, then continue.
   - Daily error: stop for the day. **Wait at least 24 hours after the error** before the next
     batch. Open-Meteo does not say whether the daily limit resets at midnight (and in which time
     zone) or after a rolling 24 hours, so do not guess. Next day, start with one test request; if
     it still says daily limit, wait a few more hours and try again.
   - Any other error (HTTP 429, 5xx, a network failure): wait 5 minutes and try once more; if it
     fails again, stop and tell the user.
5. **Use no other service and no API key.** The free API only. Open-Meteo data is licensed
   CC BY 4.0; if the results are ever published, credit Open-Meteo.
6. **Resume from the files on disk.** Before each request, skip it if its file already exists. A
   failed or limited request must leave no file behind.

## The request (copy exactly; it must match the existing cache)

```
GET https://archive-api.open-meteo.com/v1/archive
  latitude        = <lat>.toFixed(4)        (4 decimals, from the lake table below)
  longitude       = <lon>.toFixed(4)
  hourly          = temperature_2m,precipitation,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m
  timezone        = GMT
  timeformat      = unixtime
  temperature_unit   = fahrenheit
  wind_speed_unit    = mph
  precipitation_unit = inch
  start_date      = <YYYY-MM-DD>
  end_date        = <YYYY-MM-DD>
```

This is exactly what `archiveWeather()` in `tools/rating_sim.mjs` sends, except for the dates.
Use the same latitude and longitude as the lake file, because the coordinates pick the weather
grid cell. The coordinates in the table below are copied from `tools/rating_sim_lakes_all.json`
and match what the existing cache was fetched with (checked).

Success looks like `{"hourly": {...}}`; an error looks like `{"error": true, "reason": "..."}`.

## What to save, and where

- **Folder:** `build/sim/wx_archive/<folder key>/` (create as needed). `build/` is git-ignored, so
  this stays on this machine, like the existing cache. It is a new folder: the simulation tool
  does not read it, and it does not interfere with `build/sim/wx_<key>_2022-2024.json`.
- **File name:** `<start>_<end>.json`, for example
  `build/sim/wx_archive/geneva_lake_wi/2000-01-01_2000-12-31.json`.
- **Content:** the `hourly` object from the reply, saved as compact JSON with `JSON.stringify`,
  the same as the existing files (keys `time`, `temperature_2m`, `precipitation`,
  `cloud_cover`, `pressure_msl`, `wind_speed_10m`, `wind_direction_10m`, `wind_gusts_10m`;
  `time` is unix seconds in GMT). Don't pretty-print, don't convert units, don't merge files.
- **Folder key:** the lake name lowercased, every run of characters other than a-z or 0-9 turned
  into one underscore, leading and trailing underscores removed. It is in the table, and it
  is the same key the existing `wx_<key>_2022-2024.json` files use.
- **Progress log:** append one line per request to `build/sim/wx_archive/LOG.md`: date and time
  (UTC), lake, range, result (ok, or the error text), and the running estimated calls for the day.
  That is how the user (and the next session) can see where things stand.
- **Size:** roughly 7-8 MB per lake, so about **1.2 GB** in all. Check disk space first.
- **Never delete** `build/sim/wx_*.json` or anything in `build/sim/runs/`. They can't be re-fetched
  quickly.

## Order

1. **Sanity test first** (about 1 call): fetch Geneva Lake WI, `2022-01-01` to `2022-01-14`, and
   compare it with the same hours in the existing `build/sim/wx_geneva_lake_wi_2022-2024.json`
   (match by `time`). All 7 variables should be identical or very nearly so. Report the largest
   difference per variable. If they differ noticeably, **stop and tell the user**; the archive may
   have changed, which matters for mixing old and new years. Don't save this test file in
   `wx_archive/`.
2. **Lakes 1-71 first** (the fit list, `tools/rating_sim_lakes_fit.json`), then lakes 72-155.
3. **One lake at a time, all 23 files**, so every lake is complete before the next one starts and
   can be used as soon as it's done. Within a lake, go in date order.

## Checks on every file

Before saving, check the reply:

- `hourly.time` has exactly (days x 24) values, the first is the start date at 00:00 UTC, the
  last is the end date at 23:00 UTC, and each step is 3600 seconds.
- All 8 arrays have the same length.
- Count `null` values per array. A few are fine (pressure sometimes has some); if more than 1 %
  of any array is null, save it anyway but note it in the log and the report.

After each lake, log "complete" if it has all 23 files. At the end, confirm that all 155 folders
each have 23 files and no file is empty.

## Report back to the user

When stopping for the day (daily budget or limit) and again at the end:

1. Lakes complete, lakes partly done, lakes not started (counts, plus the names of the partly done).
2. Estimated calls used today, and whether any limit error occurred (exact text and time).
3. The sanity-test result.
4. Any files with many nulls or other problems.
5. How to resume (nothing to do except rerun; existing files are skipped).

You may write a small script for this and save it as a **new** file, `tools/weather_backfill.mjs`
(plain Node 18+, no installs, same style as the other tools; it must skip existing files and obey
all the rules above). Don't edit any existing tool or app file. The user commits it.

## The lakes (155)

Names, latitudes and longitudes are from `tools/rating_sim_lakes_all.json`.

### Lakes 1-71 (the fit list: do these first)

| # | Lake (name in the lake file) | Latitude | Longitude | Folder key |
|---|---|---|---|---|
| 1 | Geneva Lake WI | 42.575 | -88.505 | geneva_lake_wi |
| 2 | Mille Lacs Lake MN | 46.24 | -93.65 | mille_lacs_lake_mn |
| 3 | Lake Vermilion MN | 47.87 | -92.3 | lake_vermilion_mn |
| 4 | Leech Lake MN | 47.17 | -94.37 | leech_lake_mn |
| 5 | Lake Mendota WI | 43.105 | -89.42 | lake_mendota_wi |
| 6 | Lake Winnebago WI | 44 | -88.42 | lake_winnebago_wi |
| 7 | Chautauqua Lake NY | 42.15 | -79.4 | chautauqua_lake_ny |
| 8 | Lake Sakakawea ND | 47.55 | -101.6 | lake_sakakawea_nd |
| 9 | Table Rock Lake MO | 36.58 | -93.35 | table_rock_lake_mo |
| 10 | Kentucky Lake KY-TN | 36.7 | -88.1 | kentucky_lake_ky_tn |
| 11 | Lake Fork TX | 32.87 | -95.58 | lake_fork_tx |
| 12 | Lake Okeechobee FL | 26.95 | -80.8 | lake_okeechobee_fl |
| 13 | Lake Minnetonka MN | 44.94 | -93.58 | lake_minnetonka_mn |
| 14 | Lake of the Woods MN | 49 | -94.8 | lake_of_the_woods_mn |
| 15 | Lake Pepin MN-WI | 44.5 | -92.3 | lake_pepin_mn_wi |
| 16 | Green Lake WI | 43.82 | -88.97 | green_lake_wi |
| 17 | Lake Vieux Desert WI-MI | 46.13 | -89.1 | lake_vieux_desert_wi_mi |
| 18 | Houghton Lake MI | 44.35 | -84.77 | houghton_lake_mi |
| 19 | Torch Lake MI | 45 | -85.32 | torch_lake_mi |
| 20 | Lake Charlevoix MI | 45.28 | -85.18 | lake_charlevoix_mi |
| 21 | Fox Chain O Lakes IL | 42.4 | -88.17 | fox_chain_o_lakes_il |
| 22 | Crab Orchard Lake IL | 37.73 | -89.05 | crab_orchard_lake_il |
| 23 | Spirit Lake IA | 43.45 | -95.1 | spirit_lake_ia |
| 24 | West Okoboji Lake IA | 43.38 | -95.15 | west_okoboji_lake_ia |
| 25 | Monroe Lake IN | 39.01 | -86.45 | monroe_lake_in |
| 26 | Lake Oahe SD | 44.45 | -100.4 | lake_oahe_sd |
| 27 | Lewis and Clark Lake SD-NE | 42.87 | -97.55 | lewis_and_clark_lake_sd_ne |
| 28 | Lake McConaughy NE | 41.25 | -101.9 | lake_mcconaughy_ne |
| 29 | Milford Lake KS | 39.1 | -96.93 | milford_lake_ks |
| 30 | Lake Texoma OK-TX | 33.92 | -96.65 | lake_texoma_ok_tx |
| 31 | Grand Lake OK | 36.52 | -94.95 | grand_lake_ok |
| 32 | Lake Ouachita AR | 34.6 | -93.2 | lake_ouachita_ar |
| 33 | Bull Shoals Lake AR-MO | 36.45 | -92.85 | bull_shoals_lake_ar_mo |
| 34 | Toledo Bend Reservoir TX-LA | 31.4 | -93.65 | toledo_bend_reservoir_tx_la |
| 35 | Sam Rayburn Reservoir TX | 31.15 | -94.1 | sam_rayburn_reservoir_tx |
| 36 | Lake Guntersville AL | 34.5 | -86.2 | lake_guntersville_al |
| 37 | Lake Eufaula AL-GA | 31.8 | -85.12 | lake_eufaula_al_ga |
| 38 | Lake Seminole GA-FL | 30.78 | -84.85 | lake_seminole_ga_fl |
| 39 | Lake Lanier GA | 34.2 | -83.95 | lake_lanier_ga |
| 40 | Lake Hartwell GA-SC | 34.5 | -82.85 | lake_hartwell_ga_sc |
| 41 | Lake Marion SC | 33.5 | -80.4 | lake_marion_sc |
| 42 | Lake Norman NC | 35.58 | -80.95 | lake_norman_nc |
| 43 | Kerr Lake VA-NC | 36.55 | -78.3 | kerr_lake_va_nc |
| 44 | Smith Mountain Lake VA | 37.07 | -79.65 | smith_mountain_lake_va |
| 45 | Pickwick Lake TN-AL-MS | 35 | -88.2 | pickwick_lake_tn_al_ms |
| 46 | Norris Lake TN | 36.25 | -83.95 | norris_lake_tn |
| 47 | Lake Cumberland KY | 36.9 | -84.95 | lake_cumberland_ky |
| 48 | Sardis Lake MS | 34.4 | -89.75 | sardis_lake_ms |
| 49 | Lake Tohopekaliga FL | 28.2 | -81.38 | lake_tohopekaliga_fl |
| 50 | Flaming Gorge Reservoir UT-WY | 41 | -109.55 | flaming_gorge_reservoir_ut_wy |
| 51 | Lake Powell UT | 37.1 | -111.3 | lake_powell_ut |
| 52 | Lake Mead NV | 36.15 | -114.7 | lake_mead_nv |
| 53 | Lake Havasu AZ | 34.45 | -114.35 | lake_havasu_az |
| 54 | Elephant Butte NM | 33.2 | -107.2 | elephant_butte_nm |
| 55 | Pueblo Reservoir CO | 38.27 | -104.75 | pueblo_reservoir_co |
| 56 | Fort Peck Lake MT | 47.7 | -106.9 | fort_peck_lake_mt |
| 57 | Lake Pend Oreille ID | 48.15 | -116.45 | lake_pend_oreille_id |
| 58 | Lake Roosevelt WA | 48.2 | -118.2 | lake_roosevelt_wa |
| 59 | Lake Shasta CA | 40.8 | -122.35 | lake_shasta_ca |
| 60 | Oneida Lake NY | 43.2 | -75.9 | oneida_lake_ny |
| 61 | Lake Champlain NY-VT | 44.6 | -73.35 | lake_champlain_ny_vt |
| 62 | Conneaut Lake PA | 41.6 | -80.3 | conneaut_lake_pa |
| 63 | Pymatuning Reservoir PA-OH | 41.55 | -80.5 | pymatuning_reservoir_pa_oh |
| 64 | Raystown Lake PA | 40.35 | -78.1 | raystown_lake_pa |
| 65 | Lake Wallenpaupack PA | 41.43 | -75.2 | lake_wallenpaupack_pa |
| 66 | Candlewood Lake CT | 41.5 | -73.45 | candlewood_lake_ct |
| 67 | Quabbin Reservoir MA | 42.4 | -72.3 | quabbin_reservoir_ma |
| 68 | Moosehead Lake ME | 45.65 | -69.7 | moosehead_lake_me |
| 69 | Lake Winnipesaukee NH | 43.62 | -71.35 | lake_winnipesaukee_nh |
| 70 | Lake Hopatcong NJ | 40.95 | -74.65 | lake_hopatcong_nj |
| 71 | Deep Creek Lake MD | 39.52 | -79.33 | deep_creek_lake_md |

### Lakes 72-155

| # | Lake (name in the lake file) | Latitude | Longitude | Folder key |
|---|---|---|---|---|
| 72 | Lake Winnibigoshish MN | 47.43 | -94.2 | lake_winnibigoshish_mn |
| 73 | Rainy Lake MN | 48.6 | -93.1 | rainy_lake_mn |
| 74 | Red Lake MN | 48 | -94.95 | red_lake_mn |
| 75 | Lake Kabetogama MN | 48.45 | -93 | lake_kabetogama_mn |
| 76 | Gull Lake MN | 46.4 | -94.35 | gull_lake_mn |
| 77 | Lake Bemidji MN | 47.5 | -94.85 | lake_bemidji_mn |
| 78 | Lake Carlos MN | 45.97 | -95.35 | lake_carlos_mn |
| 79 | Sauk Lake MN | 45.8 | -94.95 | sauk_lake_mn |
| 80 | Lake Shetek MN | 44.1 | -95.7 | lake_shetek_mn |
| 81 | Lake Waconia MN | 44.85 | -93.78 | lake_waconia_mn |
| 82 | Cass Lake MN | 47.37 | -94.6 | cass_lake_mn |
| 83 | Shagawa Lake MN | 47.93 | -91.85 | shagawa_lake_mn |
| 84 | Lake Wissota WI | 44.95 | -91.35 | lake_wissota_wi |
| 85 | Chippewa Flowage WI | 45.93 | -91.15 | chippewa_flowage_wi |
| 86 | Pewaukee Lake WI | 43.075 | -88.26 | pewaukee_lake_wi |
| 87 | Lake Koshkonong WI | 42.87 | -88.95 | lake_koshkonong_wi |
| 88 | Petenwell Flowage WI | 44.15 | -89.95 | petenwell_flowage_wi |
| 89 | Lac Courte Oreilles WI | 45.9 | -91.45 | lac_courte_oreilles_wi |
| 90 | Lake Wisconsin WI | 43.4 | -89.52 | lake_wisconsin_wi |
| 91 | Lake Poygan WI | 44.12 | -88.83 | lake_poygan_wi |
| 92 | Lake Butte des Morts WI | 44.05 | -88.62 | lake_butte_des_morts_wi |
| 93 | Trout Lake WI | 46.03 | -89.67 | trout_lake_wi |
| 94 | Lake Namekagon WI | 46.2 | -91.1 | lake_namekagon_wi |
| 95 | Lake Kegonsa WI | 42.98 | -89.25 | lake_kegonsa_wi |
| 96 | Pelican Lake WI | 45.5 | -89.2 | pelican_lake_wi |
| 97 | Burt Lake MI | 45.45 | -84.7 | burt_lake_mi |
| 98 | Higgins Lake MI | 44.47 | -84.72 | higgins_lake_mi |
| 99 | Lake St. Clair MI | 42.45 | -82.75 | lake_st_clair_mi |
| 100 | Gull Lake MI | 42.4 | -85.4 | gull_lake_mi |
| 101 | Lake Gogebic MI | 46.5 | -89.58 | lake_gogebic_mi |
| 102 | Hubbard Lake MI | 44.8 | -83.55 | hubbard_lake_mi |
| 103 | Crystal Lake MI | 44.7 | -86.2 | crystal_lake_mi |
| 104 | Lake Shelbyville IL | 39.42 | -88.77 | lake_shelbyville_il |
| 105 | Kinkaid Lake IL | 37.795 | -89.455 | kinkaid_lake_il |
| 106 | Lake Springfield IL | 39.72 | -89.6 | lake_springfield_il |
| 107 | Rend Lake IL | 38.05 | -88.98 | rend_lake_il |
| 108 | Carlyle Lake IL | 38.65 | -89.35 | carlyle_lake_il |
| 109 | Clinton Lake IL | 40.15 | -88.88 | clinton_lake_il |
| 110 | Clear Lake IA | 43.13 | -93.37 | clear_lake_ia |
| 111 | Lake Rathbun IA | 40.82 | -92.9 | lake_rathbun_ia |
| 112 | Saylorville Lake IA | 41.77 | -93.73 | saylorville_lake_ia |
| 113 | Lake Red Rock IA | 41.37 | -93.02 | lake_red_rock_ia |
| 114 | Lake Macbride IA | 41.8 | -91.58 | lake_macbride_ia |
| 115 | Storm Lake IA | 42.63 | -95.17 | storm_lake_ia |
| 116 | Lake Wawasee IN | 41.4 | -85.7 | lake_wawasee_in |
| 117 | Patoka Lake IN | 38.43 | -86.7 | patoka_lake_in |
| 118 | Lake Maxinkuckee IN | 41.2 | -86.4 | lake_maxinkuckee_in |
| 119 | Lake Francis Case SD | 43.35 | -99.1 | lake_francis_case_sd |
| 120 | Lake Sharpe SD | 44.3 | -100 | lake_sharpe_sd |
| 121 | Lake Poinsett SD | 44.57 | -97.05 | lake_poinsett_sd |
| 122 | Lake Kampeska SD | 44.91 | -97.17 | lake_kampeska_sd |
| 123 | Devils Lake ND | 48.07 | -98.95 | devils_lake_nd |
| 124 | Harlan County Lake NE | 40.07 | -99.2 | harlan_county_lake_ne |
| 125 | Branched Oak Lake NE | 40.97 | -96.9 | branched_oak_lake_ne |
| 126 | Cheney Reservoir KS | 37.72 | -97.85 | cheney_reservoir_ks |
| 127 | Kanopolis Lake KS | 38.62 | -98 | kanopolis_lake_ks |
| 128 | Clinton Lake KS | 38.93 | -95.35 | clinton_lake_ks |
| 129 | Lake Eufaula OK | 35.3 | -95.55 | lake_eufaula_ok |
| 130 | Broken Bow Lake OK | 34.18 | -94.7 | broken_bow_lake_ok |
| 131 | Beaver Lake AR | 36.37 | -93.9 | beaver_lake_ar |
| 132 | Lake Livingston TX | 30.7 | -95.08 | lake_livingston_tx |
| 133 | Lake Conroe TX | 30.4 | -95.55 | lake_conroe_tx |
| 134 | Lake Travis TX | 30.43 | -97.93 | lake_travis_tx |
| 135 | Possum Kingdom Lake TX | 32.88 | -98.45 | possum_kingdom_lake_tx |
| 136 | Lake Amistad TX | 29.45 | -101.05 | lake_amistad_tx |
| 137 | Caddo Lake TX-LA | 32.7 | -94.1 | caddo_lake_tx_la |
| 138 | Lay Lake AL | 33.2 | -86.45 | lay_lake_al |
| 139 | Lake Sinclair GA | 33.15 | -83.25 | lake_sinclair_ga |
| 140 | Lake Murray SC | 34.1 | -81.4 | lake_murray_sc |
| 141 | Lake Anna VA | 38.05 | -77.85 | lake_anna_va |
| 142 | Dale Hollow Lake KY-TN | 36.6 | -85.35 | dale_hollow_lake_ky_tn |
| 143 | Barkley Lake KY | 36.85 | -87.95 | barkley_lake_ky |
| 144 | Ross Barnett Reservoir MS | 32.45 | -90.05 | ross_barnett_reservoir_ms |
| 145 | Lake Istokpoga FL | 27.4 | -81.28 | lake_istokpoga_fl |
| 146 | Lake Apopka FL | 28.62 | -81.63 | lake_apopka_fl |
| 147 | Lake George FL | 29.3 | -81.6 | lake_george_fl |
| 148 | Lake Talquin FL | 30.42 | -84.65 | lake_talquin_fl |
| 149 | Flathead Lake MT | 47.88 | -114.1 | flathead_lake_mt |
| 150 | Clear Lake CA | 39 | -122.8 | clear_lake_ca |
| 151 | Cayuga Lake NY | 42.55 | -76.65 | cayuga_lake_ny |
| 152 | Seneca Lake NY | 42.7 | -76.95 | seneca_lake_ny |
| 153 | Lake George NY | 43.6 | -73.6 | lake_george_ny |
| 154 | Sebago Lake ME | 43.85 | -70.55 | sebago_lake_me |
| 155 | Lake Mattamuskeet NC | 35.5 | -76.15 | lake_mattamuskeet_nc |
