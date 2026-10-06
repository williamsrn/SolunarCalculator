# Research brief: ideal wind for each species

**For a separate research chat** (one session). Read this file, then `docs/PROJECT_STATE.md`
§1–2.

**Before starting:** read `docs/plans/RESEARCH_METHODS.md` (how to stay under the session web-search cap: parallel agents with search budgets, fetch more than you search).

**Rules for the research chat:**
- Research and report only: don't change app code, `data/species.json` or the tools, and
  don't commit.
- Write the report to `reference_only/research/research-wind.md` (git-ignored).
- Tag every claim by source strength, and flag claims that look inflated.
- List what you couldn't reach at the end.

## Why

Every species has an ideal wind range. In it, the rating gets ×1.15. Below it ("calmer than
ideal") the rating gets ×0.95. Above it, the multiplier falls toward ×0.8 at the species'
maximum, and to ×0.7 past that ("too rough").

In a 175-lake simulation, the wind factor was on almost every one of the best days. Some
ranges look off. Muskie's ideal starts at 10 mph, so most calmer days get a small penalty,
even though many muskie are caught in light wind.

**The current values:** `docs/tables/species_settings.csv`, the `ideal wind min mph`,
`ideal wind max mph` and `max wind mph` columns. These are wind at 10 m from the forecast,
not on the water.

## What to find, per species (all 30 in `data/species.json`)

1. **How wind speed relates to catch rate or feeding.** Best evidence first:
   - **Studies:**
     - pike catch rates rose with wind (Kuparinen 2010)
     - walleye and the "walleye chop": light penetration and feeding
     - creel surveys that recorded wind
   - **Tournament or catch logs** with wind recorded.
   - **Guides and magazines,** flagged as expert opinion.
2. **The right ideal range and maximum,** in mph at 10 m:
   - Is a calm day really worse for this species, or neutral?
   - Where does wind stop helping?
   - Where does it become unfishable from a typical boat? Keep that separate from what the
     fish do.
3. **Season and clarity:** does wind matter more in clear water or in summer, or less in
   cold water?
4. **Wind direction and persistent wind** (wind blowing into a shoreline for hours): a short
   summary only. The weather-story work covers this separately
   (`docs/plans/WEATHER_STORY_PLAN.md`).

## Report format

1. **Bottom line:** the species whose ranges should change most.
2. **A table:**

   | Species | Current min / max / limit mph | Suggested | Is calm a penalty? (yes / neutral) | Evidence (tagged) | Confidence |
   |---|---|---|---|---|---|

3. **Proposed values as JSON:**
   `{ "muskellunge": { "idealMinMph": 5, "idealMaxMph": 20, "maxMph": 30, "calmPenalty": false } }`
4. **Flagged claims and conflicts.**
5. **What couldn't be searched or reached.**
