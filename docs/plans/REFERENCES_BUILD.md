# Handoff: build the References page data

**For a separate chat.** Read this file and `docs/PROJECT_STATE.md` §1–2 first.

**Rules:**
- Write `tools/build_references.py` and the file it produces, `data/references.json`.
- Don't change the app or the References page (`references.html`, `js/references.js`). If the
  data really can't fit the format below, stop and report.
- Stage with `git add -A` and give the user a commit message; don't commit.

## Goal

`references.html` lists every research source behind the rating rules, grouped by topic, with
a type label, a search box and type filters. It reads `data/references.json`. That file holds
5 sample entries now (`"sample": true`). Build the real one from the research source inventory.
The script must be rerunnable after future research.

## Inputs (all in `reference_only/`, git-ignored, on this machine)

- **`reference_only/research/source-inventory/sources.csv`:** 2,292 unique linked sources
  (more after future research). Columns:
  - `key`: the de-duplicated URL key
  - `category`
  - `url`
  - `chats`: which research chats cited it
  - `files`: which report files cite it, `;`-separated
- **`reference_only/research/source-inventory/inventory.py`:** its `REPORTS` list has the full
  path of every report file, including part files in subfolders such as `phase-cool-parts/`,
  `phase-warm-parts/`, `moon-remaining/parts/`, `wind-parts/` and `muskie-prespawn-parts/`. Use
  it to find the files named in the `files` column.
- **The report files:** most cite a source in a reference list line, such as:
  `- [M4] Vinson & Angradi 2014, "Muskie Lunacy: Does the Lunar Cycle Influence Angler Catch of Muskellunge?" *PLOS ONE* — study. https://pmc.ncbi.nlm.nih.gov/articles/PMC4037224/`.
  Others cite it inline in a sentence or a table cell.

## Output: `data/references.json`

The format is in the header of `js/references.js` and in the current sample file:

```json
{ "generated": "YYYY-MM-DD",
  "topics": [ { "id": "moon", "name": "Moon and sun", "about": "..." }, ... ],
  "types":  [ { "id": "peer", "name": "Peer-reviewed" }, ... ],
  "sources": [ { "citation": "...", "url": "https://...", "type": "peer", "topics": ["moon"], "year": 2014 } ] }
```

- **Topics and types:** keep the ids, names and order from the sample file. Drop `"sample"`.
- **Layout:** one source per line, to keep diffs readable. Sort by topic, then citation.

### `type`, from `category`

| category | type |
|---|---|
| Peer-reviewed papers | `peer` |
| Theses and dissertations | `thesis` |
| Government agency reports, data and regulations | `agency` |
| Public datasets and results databases | `dataset` |
| University, extension, nonprofit and reference sites | `edu` |
| Books and historical archives | `book` |
| Magazines, news, guides and expert articles | `media` |
| Videos | `video` |
| Forums, blogs and app/marketing pages | `web` |

### `topics`, from the files that cite the source (a source can have several)

| topic | report files |
|---|---|
| `moon` | `research-moon.md`, `research-moon-followup*.md`, `research-moon-remaining.md` and its parts, `moon-*` folders |
| `seasons` | `research-{bass,catfish,panfish,percids-esocids,trout,new-species}.md`, `research-phase-activity-*.md` and their parts, `research-muskie-prespawn.md` and its parts |
| `weather` | `research-weather-fronts.md`, `research-wind*.md` and the wind parts |
| `night` | `research-night-feeding.md`, `research-night-angler-pass.md` |
| `lakes` | `research-turnover.md` |
| `data` | `research-state-fish-data.md`, and anything else not matched above |

### `citation`: readable text, built from the report line that cites the URL

1. **Find the lines** in the source's files that contain its URL (normalize trailing slashes
   and `http`/`https`).
2. **Clean each line:**
   - Remove the URL itself and list markers.
   - Remove bracket tags like `[M4]`, `[L1]`, `[W10]`.
   - Remove evidence tags like `[PR]`, `[AG]`, `[LD]`, `[EX]`, and the ⚑ flag.
   - Remove markdown (`*`, `**`, backticks, `[text](url)`, leaving just the text).
   - Remove trailing notes like "— study", "(search summary)", "*(abstract only)*",
     "(blog/forum, n.d.)".
   - Tidy the punctuation and spaces.
3. **Pick the best line:** prefer a reference-list line (one that starts with a tag or author)
   over an inline mention, and the most complete one (authors, year, title).
4. **If nothing usable is found,** build a fallback from the page title in the URL path, e.g.
   "In-Fisherman: full moon walleyes", and count it. Don't fetch the web to fill gaps; fetching
   2,000+ pages is out of scope.
5. **`year`:** the first 19xx/20xx year in the citation, or null.

Citations are bibliographic data only (authors, year, title, publisher). Never copy quoted text
from the sources.

## Checks before handing back

- Every row in `sources.csv` becomes exactly one entry (same count). Every entry has a type and
  at least one topic.
- The report shows:
  - counts by type and by topic
  - how many citations are fallbacks, with 15 examples
  - 20 random citations, to check the cleaning
- Open `http://localhost:8765/references.html` with the dev server (`python -m http.server
  8765` in the repo root). Check that it loads, that the summary line no longer says "SAMPLE",
  that search and the type filters work, and that there are no console errors.
- Add `tests/references.test.mjs`. It should check that `data/references.json` matches the
  format: topics and types present, every source has a citation, a known type, at least one
  known topic, and a URL or null. Run `npm test`.
- Note the file size; a few hundred KB is fine.

## Report back to the user

Paste in the counts by type and topic, the fallback count with examples, and any problems. Add a
line to `docs/PROJECT_STATE.md` §9 ("Where things are"):
"References page data: `tools/build_references.py` → `data/references.json`; rerun after new
research."
