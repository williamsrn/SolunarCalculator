# Handoff: UI fixes (location picker on phones, "Mission date", lake name aliases)

**For a separate chat.** Read this file, then `docs/PROJECT_STATE.md` §1–3 (the layout is
described in §3).

**Rules:**
- The user commits. Stage with `git add -A` and give a commit message; don't commit.
- Discuss before big changes: show the approach, or a quick mockup, before rebuilding.
- **Only touch** `index.html`, `style.css`, `js/app.js` and `js/map.js`.
  - A rating simulation may be running, and it loads the other `js/` modules.
  - Don't change `js/scoring.js`, `js/species.js`, `js/turnover.js`, `js/watertemp.js`,
    `js/solunar.js`, `js/weather.js`, `data/` or `tools/`.

## The layout today

The page has three parts:

1. **Setup bar:**
   - a location button (place name plus "Change ▾")
   - date
   - species
   - water temperature
2. **Hero:** the rating and the hourly chart.
3. **Tabs:** Where to Look, Timing, Weather, Lake, My Log.

"Change" opens a panel (`#loc-panel`) inside the setup bar, after all the other inputs. The panel
holds:
- the coordinates and the editable name
- the Leaflet map
- saved spots
- search
- latitude and longitude
- "DONE"

The map is created while the panel is hidden, so `MapPicker.refresh()` re-measures it when the
panel opens.

## Problem 1: the location picker is hard to use on a phone (the user's words, summarized)

- **Opening:** "Change" opens the map at the bottom of the setup bar, below date, species and
  water temperature, so on a phone only the top of the map is visible.
- **Scrolling down to see it:** the user hits the species list or the water temperature by
  accident.
- **Touching the map:** it pans the map and takes the page scroll, so the page won't scroll and
  still only the top of the map shows.
- **Once scrolled down:** the location button with "Done" is off the top of the screen, and it's
  unclear what to do next.
- **"Change" / "Done" were confusing at first on a big screen too.**

**What a fix should give:**
- **On a phone,** the whole map and the actions are visible at once with no scrolling. A
  full-screen picker (or an overlay sheet) works well:
  - a header with "Pick a location"
  - the map filling most of the screen
  - search and saved spots above or below it
  - a sticky bottom bar with **Use this location** and **Cancel**
- **On a big screen,** the picker sits directly under the location button, above the date,
  species and water inputs, or as a popover or dialog, so nothing else is in between.
- **Clear wording:** for example "Change location", and in the picker "Use this location" /
  "Cancel", instead of "Change" / "Done".
- **The map must not trap the page scroll on touch screens.**
  - **Option:** Leaflet's `dragging` off for one finger (two-finger pan, with a hint "Use two
    fingers to move the map").
  - **Option:** a tap-to-activate overlay.
  - **Not needed** in the full-screen picker, where the map is the whole view.
- **Keep everything that works now:**
  - GPS
  - map pin and drag
  - search results
  - saved spots: save, delete, the "same lake" prompt
  - manual coordinates
  - the editable name
  - the lake outline
  - the picker opening by itself when GPS fails
- **Accessibility:** focus moves into the picker when it opens and back to the button when it
  closes; Escape closes it.

## Problem 2: bring back "Mission date"

The setup bar's date label says "DATE". Change it back to **"MISSION DATE"**.

## Problem 3: "Lake Geneva" vs "Geneva Lake" (and lake name aliases in general)

- **The facts:** the lake in Walworth County, Wisconsin is **Geneva Lake**. **Lake Geneva** is
  the city on its northeast shore (Geneva Township is next to it). People (and some DNR reports)
  use the two names interchangeably for the lake, and the lake data (LAGOS-US, id 4394) calls it
  "Lake Geneva".
- **Wanted:**
  - **Show "Geneva Lake"** as the lake's name.
  - **When it's picked,** show a short note, e.g. "Often called Lake Geneva, which is the city on
    its northeast shore."
  - **Search:** "Lake Geneva, WI" (or "Lake Geneva Wisconsin") should find Geneva Lake, WI. Today
    it lands on the city.
- **Suggested way (general, not a one-off):** a small committed data file, e.g.
  `data/lake_names.json`, keyed by LAGOS id:

  ```json
  { "4394": { "name": "Geneva Lake",
              "aka": ["Lake Geneva"],
              "note": "Often called Lake Geneva, which is the city on its northeast shore (Geneva Township is next to it)." } }
  ```

  - **Naming:** the app's lake naming (`nameLocation()` / the LAGOS name in `js/app.js`) uses
    `name` and shows `note`.
  - **Search:** checks `aka` names (with the state) before or alongside the place search
    (`js/geocode.js`), and offers the lake as a result. The lake's center is in the lake tiles;
    or store `lat`/`lon` in the file.
  - This is allowed in addition to the files listed in the rules: `data/lake_names.json`
    (new) and `js/geocode.js`.
- The simulation's lake lists already say "Geneva Lake WI"; no change there.

## Checks before handing back

- Start the dev server with the preview tool (`.claude/launch.json`, name `solunar`) or run
  `python -m http.server 8765` in the repo root, then open http://localhost:8765.
- The browser caches the JS and CSS. After changes, fetch the files with `cache: 'reload'` and
  reload the page.
- **On a phone-size viewport (375×812), pick a location four ways:** map tap, search, saved
  spot and coordinates. In each case you should see the whole map and the actions without
  scrolling, and leave the picker without confusion.
- **Desktop (about 1280 px):** the same flows.
- No console errors. `npm test` passes.
- **Search check:** "Lake Geneva, WI" finds Geneva Lake; picking the lake shows "Geneva Lake"
  and the note.
- **Update `docs/PROJECT_STATE.md`:** item 6 under "Next" in §6 (mark it done), and the
  "Layout" notes in §3.
- **Next:** the trip planner, `docs/plans/TRIP_PLANNER.md`.

## Not part of this

- **The trip planner:** designed in PROJECT_STATE §6, built later in the main chat.
- **The rating, calibration or species settings.**
