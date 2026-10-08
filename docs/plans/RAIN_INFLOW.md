# Notes: rain, rising water and inflows (later)

**Status:** ideas only, not started (user, 2026-10-07). Research first, then build.

## What the app does today

- Heavy rain (0.25+ in/hr) that hour: ×0.85 (`rainFactor` in `js/scoring.js`).
- Thunderstorms: a safety warning only, no score change.
- Nothing looks at the days before.

## The idea (the user's)

Rain over the last few days, at the lake and in the area that drains into it, means the
inflows are running: fresh, cooler, oxygenated water carrying food. Catfish anglers count on
it, and the catfish research mentions it ("nights after summer thunderstorms are productive
because runoff brings cooler, oxygenated water", `reference_only/research/research-catfish.md`).
For sight feeders (bass, walleye, crappie) muddy, cooler water usually slows the bite, though
some feed on the bait the flow flushes out.

## How it could work

- **Weather:** the Open-Meteo forecast API returns past days in the same request
  (`past_days`), so the lake's own recent rain needs no extra request. The simulation already
  has full archive weather.
- **Where the water comes from:** not simply "north". Use a few points around the lake (e.g.
  4 points 30-50 miles out); Open-Meteo takes several coordinates in one request. A better
  version could use the lake's watershed (LAGOS-US has watershed data), or its inflow
  direction for reservoirs on a river.
- **Lake size sets the lag:** small lakes rise within hours to a day; big reservoirs over
  several days. LAGOS has lake area and watershed area.
- **A new factor ("fresh inflow after rain"):** per species, a sign and size, with a lag and
  duration. Positive for catfish; probably negative for sight feeders in the muddy water,
  positive near the inflow itself.

## Research questions (a brief for a research chat, per `docs/plans/RESEARCH_METHODS.md`)

1. Which species bite better or worse after rain and rising water, and by how much (creel or
   tournament data first, then guides)?
2. How much rain it takes (in over how many days), and does it matter if it falls on the lake
   or across the watershed?
3. How many days later the effect shows and how long it lasts, by lake or watershed size.
4. Water temperature: summer rain cools the inflow (often good); spring and fall cold rain can
   shut the bite down.
5. Clarity: how much the mud plume matters, and for which species.

## Related open items

- Channel catfish 10s (`docs/PROJECT_STATE.md` §6, item 1): their conditions top out around
  ×1.12-1.18; rain and inflows are probably the missing catfish trigger.
- State DNR creel data (the user plans to request it) could show the rain effect directly.
