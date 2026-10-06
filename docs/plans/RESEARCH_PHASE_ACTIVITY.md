# Research brief: how well each species bites in each seasonal phase

**For separate research chats.** Read this file, then `docs/PROJECT_STATE.md` §1–2 and §6.

**Before starting:** read `docs/plans/RESEARCH_METHODS.md` (how to stay under the session
web-search cap: parallel agents with search budgets, fetch more than you search; its §6 preamble
goes into every agent's prompt) and `reference_only/research/source-inventory/RESOURCE_COUNTS.md`
(the running source tally this session adds to at the end).

**Rules for the research chat:**
- Research and report only: don't change app code, `data/species.json` or the tools, and
  don't commit.
- Write the report to `reference_only/research/` (git-ignored).
- Tag every claim by source strength, and flag claims that look inflated.
- Keep a list of what you couldn't reach (paywalls, blocks) at the end.

**Two sessions** (one session's web search budget won't cover all 30 species):
- **Session 1, warmwater:** largemouth, smallmouth, striped and hybrid striped bass, white
  bass, black and white crappie, bluegill, redear, pumpkinseed, green sunfish, rock bass,
  channel/blue/flathead catfish, bullheads, carp, buffalo, drum.
  Report: `reference_only/research/research-phase-activity-warm.md`.
- **Session 2, cool and coldwater:** walleye, sauger, yellow perch, northern pike, muskie,
  rainbow/brown/brook/lake trout, burbot. Plus the built-in "General (all species)"
  profile, as a sanity check.
  Report: `reference_only/research/research-phase-activity-cool.md`.

## Why

The app rates each day for a species. One of the biggest levers is the seasonal phase the
water temperature puts the species in (winter, pre-spawn, spawn, post-spawn, summer, early
fall, turnover, late fall, and so on). Each phase has an **activity** value that multiplies
the rating.

These values were judgment calls. The earlier research (`reference_only/research/research-
{bass,catfish,panfish,percids-esocids,trout}.md`) covered where the fish are and how they
behave, not how well they bite. A 175-lake simulation shows that they drive most of the low
days and the fall peak: 35% of the best days fell in October.

## What the values mean

- **The scale:** 1.0 = a typical open-water day for that species. 1.2–1.3 = one of the best
  times of the year to catch it. 0.5–0.7 = hard to catch (dormant, spawning, recovering).
  The values are relative within a species, not between species.
- **They describe catchability:** how often fish bite for an average angler. They are not
  about fish size or regulations. A closed season is noted separately (`closedSeason`), so
  don't lower a value because the season is closed.
- **The current values:** `docs/tables/species_phases.csv`, the `activity (rating multiplier)`
  column, with each phase's water temperatures and season (warming, cooling or any).
  Phase details are in `data/species.json` (field guide `data/README.md`).

## What to find, per species and phase

1. **How catch rate or feeding compares across phases.** Best evidence first:
   - **Creel surveys:** catch per hour by month or water temperature (state DNR reports, the
     Escanaba Lake long-term creel, Mille Lacs).
   - **Bioenergetics:** maximum consumption against temperature (Fish Bioenergetics 3.0/4.0
     species parameters, Hanson et al.). This gives a relative feeding capacity at each
     temperature, so it maps directly onto the phase bands. Use it for every species that
     has parameters.
   - **Tournament results by month,** with lake and year factored out where possible (bass,
     walleye, crappie, catfish circuits).
   - **Telemetry and accelerometer activity** by season and temperature.
   - **Angler logs and catch-record programs** (Muskies Inc., state trophy programs), with
     their effort bias noted.
   - **Guides and magazines** are welcome, but flag them as expert opinion.
2. **Whether the phase temperature bands are right,** with corrections if not.
3. **Regional differences:**
   - South vs. north: Florida bass spawn January–March; southern muskie fisheries (Cave Run
     KY, Tennessee, Virginia) in late winter and early spring.
   - Natural lakes vs. reservoirs vs. rivers.
4. **Spawn:** bed-guarding fish bite defensively (catchable) but may not feed. Muskie
   spawners don't feed for up to about 3 weeks. Give the value an angler would experience.
5. **Ice season:** first-ice and late-ice bites (walleye, perch, crappie, pike, bluegill)
   compared with mid-winter.
6. **Early phases in the south:** some southern reservoirs sit at 48–53°F in January, so a
   temperature-only phase can read "Spawn" weeks early (muskie report, suggestion 2). For
   each species, give the earliest realistic spawn date by latitude, if sources have it.

## Specific questions

- **Muskie: pre-spawn is already researched.** Read `reference_only/research/research-muskie-prespawn.md`
  ("Pre-spawn muskie: what the evidence says" and "Suggestions for the app") and don't redo it.
  - Its findings: keep pre-spawn at 1.1 (now set); about 0.6 would suit northern lakes below
    45°F, which are mostly closed then. The spawn's "don't feed for 3 weeks" is unsourced.
  - Still to answer here: how do spawn (0.5), post-spawn (0.8), early fall (1.25) and late
    fall (1.3) compare with summer (1.0)?
- **Smallmouth:** winter is now 0.7 (bite reasonably well to about 43°F, very slow below
  40°F). Would a split at about 40°F be better?
- **Fall in general:** "Early fall" is 1.15–1.25 for many species, and it dominates the best
  days. Is fall really that much better than summer and spring for each species?
- **Summer:** most species are at 1.0. Is there a real summer slump for some (bass in very
  hot water, walleye in midsummer)?
- **Panfish and catfish:** do they have strong seasonal peaks at all, or is the bite fairly
  even through open water?

## Report format

1. **Bottom line:** the biggest changes suggested, and how confident.
2. **Per species, a table:**

   | Phase | Water °F | Season | Current activity | Suggested | Evidence (tagged) | Confidence |
   |---|---|---|---|---|---|---|

3. **Proposed values as JSON,** ready to apply:
   `{ "muskellunge": { "Pre-spawn": 1.1, "Spawn": 0.5 }, ... }`
4. **Band corrections** (temperatures or seasons), each with sources.
5. **Flagged claims and conflicts.**
6. **What couldn't be searched or reached.**

## How the results get used

The main chat tests the proposed values in `tools/rating_fit.mjs` against the latest
simulation dump. Each day's phase is in the dump, so no new simulation run is needed. Then it
reports the effect on the rating bands to the user before changing `data/species.json`.

## At the end: record what the session used

Follow `docs/plans/RESEARCH_METHODS.md` §7 and "Adding a future chat" in
`reference_only/research/source-inventory/RESOURCE_COUNTS.md`:
- Add this session's report file(s) to `REPORTS` in `inventory.py` with the chat label
  `phase-warm` (Session 1) or `phase-cool` (Session 2), then run `python inventory.py` from that folder.
- Add any datasets you analysed, this session's web-search count and the species covered
  to `RESOURCE_COUNTS.md`.
- Other research sessions may be running at the same time and editing the same files: re-read
  `inventory.py` and `RESOURCE_COUNTS.md` right before you edit them, and change only your own
  entries.
