# Handoff: give every lake a name and outline ("Option B")

> **Status: done in v1.12 (2026-10-03)** with `--include named10` (the default): 63,459
> lakes (including all 7,825 MidFish lakes), 900 tiles, 24.7 MB. Results and findings are in `docs/PROJECT_NOTES.md` §4 (Lake
> data build). The text below is the original plan.

**For a new chat to work through.** Read this file, `docs/PROJECT_STATE.md` and
`docs/PROJECT_NOTES.md` first.

**Working rules:**
- The user commits: stage with `git add -A` and write a commit message; don't commit.
- Discuss before big changes.
- Imperial units in the app.
- Report findings back to the user.

## Goal

Today the lake tiles (`data/lakes/`, ~15.5 MB, 816 tiles) hold **23,533 lakes**: only LAGOS-US
lakes with a measured depth or summer water-quality data. A pin on any other lake gets no
outline and no LAGOS name, and falls back to OpenStreetMap naming, which can be wrong.

Goal: include many more lakes, at least every **named lake of 10 acres or more**, so any
reasonable fishing lake gets its name, outline, area, shape and county. Those lakes still
won't have depth or water quality.

## The data is already downloaded (git-ignored, in `reference_only/`)

| What | Path | Notes |
|---|---|---|
| **Outlines for ALL 479,950 LAGOS lakes** | `reference_only/edi.1016.2 LAGOS_US_RESERVOIR/LAGOS_US_RESERVOIR.gpkg` (1.2 GB) | GeoPackage (SQLite). Feature table `LAGOS_US_RESERVOIR`, EPSG:5070 (CONUS Albers), column `lagoslakeid`; get the geometry column name from `gpkg_geometry_columns`. **This is the file `tools/build_lakes.py` already reads** (`read_outlines`). It just filters to 23,533 ids. |
| Names, location, state, county, elevation, NHD id | `reference_only/edi.854.1 LAGOS-US LOCUS/lake_information.csv` (128 MB, 479,950 rows) | `lagoslakeid, lake_namegnis, lake_namelagos, lake_lat_decdeg, lake_lon_decdeg, lake_elevation_m, lake_centroidstate, lake_county, lake_nhdid, …`. Some names contain commas (quoted). |
| Area and shape | `reference_only/edi.854.1 LAGOS-US LOCUS/lake_characteristics.csv` | `lake_waterarea_ha, lake_perimeter_m, lake_shorelinedevfactor, lake_mbgconhull_length_m, lake_mbgconhull_width_m, lake_meanwidth_m, lake_connectivity_class, lake_glaciatedlatewisc` |
| Natural lake vs. reservoir | `reference_only/edi.1016.2 LAGOS_US_RESERVOIR/lake_reservoir.csv` | `lake_rsvr_class` |
| Depth / water quality | DEPTH `edi.1043.1/lake_depth.csv`, LIMNO `edi.1439.5 …/chemistry_limno.csv` | Only for the current 23.5k lakes |
| (Not needed) full LOCUS GIS | `reference_only/edi.854.1_ LAGOS-US LOCUS_FULL/gis_locus_v1.0_gpkg/gis_locus_v1.0.gpkg` (19 GB) | Same 479,950 outlines plus watersheds. The RESERVOIR gpkg above is enough. |

All four LAGOS modules are **CC BY 4.0**; the footer credit already covers them.

## Counts and size estimates (measured 2026-10-03)

| Group | Lakes | Avg. outline points after 20 m simplification | Extra size (raw, before gzip) |
|---|---|---|---|
| All LAGOS lakes | 479,950 | — | — |
| Named (GNIS or LAGOS name) | 87,040 | — | — |
| **Named, ≥ 10 acres** | **58,933** | 45 | **~19 MB** |
| Unnamed, ≥ 10 acres | 77,091 | 18 | ~16 MB |
| Named, < 10 acres | 28,107 | 8 | ~5 MB |
| All, ≥ 10 acres | 136,024 | — | ~35 MB |

These groups include most of the current 23,533 lakes, so the real increase is somewhat
smaller. Sizes were estimated from 2,000-lake random samples with the build's own
`parse_gpkg_rings` + `simplify` and ~133 bytes of record and strings per lake; the
estimate script runs in ~12 s.

Named lakes ≥ 10 acres by state: MN 8,378, MI 4,765, WI 4,396, TX 3,194, FL 2,751, NY 2,669,
ME 2,307, GA 2,179.

**Recommended first target:** current lakes + named lakes ≥ 10 acres. Tiles go from about
15.5 MB to about 30–35 MB; web servers gzip them, and the app loads only the 1° tile under
the pin. Unnamed lakes can be a second step if wanted.

## How the current build works (`tools/build_lakes.py`)

- `build_lakes(src)` (~line 403):
  1. Reads DEPTH and LIMNO.
  2. Picks the lakes to include: **`ids = set(depth) | with_trophic`** (~line 416). **This
     is the line to change.**
  3. Reads LOCUS info/shape and RESERVOIR for those ids (`read_selected`).
  4. Reads outlines (`read_outlines`: one pass over the gpkg, Albers → lat/lon, drops rings
     under 0.5 ha, Douglas–Peucker 20 m).
  5. Builds one record per lake.
- Records hold NaN / 0xFFFF for missing values, so outline-only lakes fit the **existing
  "LKT1" tile format with no format change**. The format is documented at the top of the
  script, and the record layout is written into `data/lakes/index.json`.
- Tiles: 1° cells, and a lake goes in every cell its outline touches (`lake_tiles`). Tile
  limits: u16 lake count and u16 string-table indexes per tile (65,535). Check the densest
  Minnesota cells stay under that; they should, with a few thousand lakes each.
- The run takes about 2 minutes today; expect several more with 60k+ outlines.
- `--debug build` writes `build/lakes.json`, which is git-ignored.
- Spot checks at the end (Geneva, Delavan, Mille Lacs, Vermilion, Mendota) must still pass.

## Suggested steps

1. **Selection option:** add `--include` to `build_lakes.py`, e.g. `data` (today),
   `named10` (data + named ≥ 10 acres, recommended), `all10`, `all`. Make `named10` the
   default once checked. Read names and area for all 479,950 lakes first, to decide the ids
   before reading outlines.
2. **Build** and record the counts, tile sizes (largest tile raw and gzipped), outline
   points and run time.
3. **Add spot checks** for small named lakes not in the data set today (pick a few in WI and
   MN), and one lake under 10 acres that should be left out.
4. **App changes** (`js/app.js`; `js/lakedb.js` should need none):
   - `renderLagos()` (~line 970): for a matched lake with no depth or TSI, show its name,
     place and shape facts, plus a note like "No depth or water-quality data for this lake;
     enter the max depth under Advanced if you know it". Replace the hard-coded "covers about
     23,500 US lakes" text with the new count.
   - `loadLake()` already falls back to the Water Quality Portal (filtered to the lake
     outline) when LAGOS has no TSI. Confirm that it works.
   - The turnover model already handles an unknown depth (it uses a likelihood from TSI)
     and uses the area for the thermocline estimate. Confirm the Lake Layers panel reads
     sensibly.
   - Naming: `nameLocation()` uses the LAGOS name first, so more lakes get proper names
     without OpenStreetMap.
   - Fish data: `FishDB.forLake(lake)` looks up by LAGOS id and lake center, so MidFish
     lakes not in today's tiles start matching automatically. Count how many more match.
5. **Tests:** add a `tests/lakedb.test.mjs` that decodes a tile and finds a lake by point
   (Geneva, and a newly added small lake). The test loader `tests/load.mjs` already stubs
   `fetch` to read repo files. Run `npm test`.
6. **Docs:** update `docs/PROJECT_NOTES.md` (data build section, counts, sizes),
   `docs/PROJECT_STATE.md`, and the build script's docstring.
7. **Repo size:** `data/lakes/` would roughly double (~30–35 MB) and change wholesale on
   each rebuild. Tell the user before committing; Git LFS or keeping fewer rebuilds are
   options.

## Things to report back to the user

- Chosen include rule and why.
- Final counts: lakes, named lakes, lakes with outlines, tiles, total MB, largest tile raw
  and gzipped, build time.
- Any problem lakes (giant multi-part lakes, reservoirs with odd names, duplicate names in
  one tile).
- How many more MidFish fish-survey lakes now match a pin.
- Browser check: pins on a few small named lakes show a name and outline; a lake with no
  data shows the friendly note; no console errors.

## Out of scope here

- **Sub-basin names** (e.g. "Vermilion (East)"): need Minnesota DNR hydrography sub-basin
  polygons; LAGOS doesn't split basins.
- **Great Lakes:** not in LAGOS at all; that's a separate GLAHF data idea.
