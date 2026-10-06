# Research brief: the moon and the species the moon research missed

**For a separate research chat** (one session).
- **Read first:** this file, `docs/PROJECT_STATE.md` §1–2 and §6.
- **The moon report's method:** `reference_only/research/research-moon.md`, §1 and §5–8.
  This research adds species to that report and uses the same method, tags and format.

**Before starting:** read `docs/plans/RESEARCH_METHODS.md` (how to stay under the session
web-search cap: parallel agents with search budgets, fetch more than you search; its §6 preamble
goes into every agent's prompt) and `reference_only/research/source-inventory/RESOURCE_COUNTS.md`
(the running source tally this session adds to at the end).

**Rules:**
- Research and report only: don't change app code, `data/species.json` or the tools, and
  don't commit.
- Write the report to `reference_only/research/research-moon-remaining.md` (git-ignored).
  Put any data and scripts in `reference_only/research/moon-remaining/`.
- **Tag every claim** as in the moon report: [PR] peer-reviewed, [AG] agency or creel data,
  [LD] large dataset analysis not peer-reviewed, [EX] expert/guide/magazine. Flag claims that
  look inflated with ⚑.
- Count effort where you can: people fish more on "good moon" days, so catch counts without
  effort overstate moon effects (moon report §1, item 9).
- List what you couldn't reach at the end.

## Species

| Group | App ids | Why look |
|---|---|---|
| Striped, hybrid striped and white bass | `striped-bass`, `hybrid-striped-bass`, `white-bass` | Night fishing under a full moon is a strong angler tradition for stripers. Saltwater striper moon and tide studies exist; check whether any of it carries over to reservoirs. White bass spawning runs: any moon timing? |
| Carp and buffalo | `common-carp`, `buffalo` | UK carp angling has a large moon literature and long catch logs (fishery and match records), some with data. Buffalo: anything at all, or borrow from carp |
| Burbot | `burbot` | Nocturnal, and spawns under the ice in midwinter at night. Is spawning or feeding tied to dark (new moon) nights? |
| Freshwater drum | `freshwater-drum` | Low priority: a quick check only; otherwise borrow from carp |

Not needed: pumpkinseed, green sunfish and rock bass borrow from bluegill; bullheads borrow
from catfish.

## What to find (as in moon report §5)

For each species:
1. **Moon phase by day:** is catch or feeding different around new and full moon vs. the
   quarters, and which is stronger?
2. **Moonlight at night:** does a bright moon that's up help, hurt or not matter? Does water
   clarity change that?
3. **Daily events** (moonrise/moonset, moon overhead/underfoot): any tested effect?
4. **Spawning:** any moon timing?
5. **Season and place:** where an effect exists, is it limited to some months or regions?

## The current settings to compare against

Each species' `lunar` section in `data/species.json` (field guide `data/README.md`):
- **`sensitivity`:** how much the moon phase matters (0–1; the default floor is now 0.6).
- **`newMoonWeight` / `fullMoonWeight`:** the relative strength of new vs. full moon.
- **`majorWeight` / `minorWeight`:** majors 0.8–0.9, minors 1.0 for every species.
- **`fullMoonNightFeeding`:** moonlit nights, −1 to 1, counted only while the moon is up.
- **`spawnMoonBonus`:** a spawn-time bonus around the full (and optionally new) moon.

| Species | sensitivity | new / full | major / minor | moonlit nights |
|---|---|---|---|---|
| Striped bass | 0.8 | 1.0 / 1.0 | 0.8 / 1.0 | 0.3 |
| Hybrid striped bass | 0.7 | 0.9 / 0.9 | 0.8 / 1.0 | 0.3 |
| White bass | 0.6 | 0.9 / 0.9 | 0.9 / 1.0 | 0.3 |
| Burbot | 0.6 | 1.0 / 0.5 | 0.8 / 1.0 | 0 |
| Common carp | 0.6 | 0.8 / 0.8 | 0.8 / 1.0 | 0 |
| Buffalo | 0.6 | 0.8 / 0.8 | 0.8 / 1.0 | 0 |
| Freshwater drum | 0.6 | 0.8 / 0.8 | 0.8 / 1.0 | 0 |

## Report format

Keep it short; this is an addendum to the moon report.
1. **Bottom line:** what changes, and how confident.
2. **Per species:** findings by component (1–5 above), tagged.
3. **A matrix row per species,** as in moon report §7:
   phase by day, moonlight at night, moonrise/set, overhead/underfoot, spawn moon, overall.
4. **Settings to revisit,** as in moon report §8.7:

   | Species / setting | Now | Evidence points to | Confidence |
   |---|---|---|---|

5. **Proposed values as JSON,** ready to apply:
   `{ "burbot": { "newMoonWeight": 1.0, "fullMoonWeight": 0.5, "fullMoonNightFeeding": -0.2 } }`
6. **Flagged claims and conflicts.**
7. **What couldn't be searched or reached.**

## At the end: record what the session used

Follow `docs/plans/RESEARCH_METHODS.md` §7 and "Adding a future chat" in
`reference_only/research/source-inventory/RESOURCE_COUNTS.md`:
- Add this session's report file(s) to `REPORTS` in `inventory.py` with the chat label
  `moon-3`, then run `python inventory.py` from that folder.
- Add any datasets you analysed, this session's web-search count and the species covered
  to `RESOURCE_COUNTS.md`.
- Other research sessions may be running at the same time and editing the same files: re-read
  `inventory.py` and `RESOURCE_COUNTS.md` right before you edit them, and change only your own
  entries.
