# Handoff: UI fixes (location picker on phones, "Mission date")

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
- **Update `docs/PROJECT_STATE.md`:** item 6 under "Next" in §6 (mark it done), and the
  "Layout" notes in §3.

## Not part of this

- **The trip planner:** designed in PROJECT_STATE §6, built later in the main chat.
- **The rating, calibration or species settings.**
