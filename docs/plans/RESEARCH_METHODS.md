# How to run a research session without hitting the web-search cap

**For any research chat.** Read this before starting. It describes how the moon follow-up and muskie
pre-spawn research (2026-10-05) were done in one session, without hitting the limit that stopped the first
moon session.

## The limit

- **The first moon session stopped at about 200 web searches.** Every search by every subagent counted toward
  that one session total. After that, the session could only fetch URLs it already knew.
- **Only web searches seem to count. Page fetches don't.** Downloading a page or file (the fetch tool, or `curl`
  in the shell) and calling a data API didn't count in either session.
- **For comparison:** the follow-up session ran 11 subagents on about 130 searches in total and never hit the
  cap.

## The approach in one line

Search a little to find where the data lives, then fetch a lot: agency PDFs, public data endpoints, scholarly
APIs and the Wayback Machine.

## 1. Split the work into parallel agents, each with a search budget

- **Split by topic,** e.g. one agent for tournaments, one for each species group, one for videos. Run them in
  the background, in parallel.
- **Give each agent a hard budget:** "at most N WebSearch calls for you; all agents share one session-wide
  cap." Keep the total under about 170 so the main chat has some left. Agents used well under their budgets:
  4–22 each against budgets of 10–25.
- **Give each agent:**
  - The exact line ranges of existing reports to read, not whole files. This saves time and context.
  - One output file: `reference_only/research/<topic>-parts/<name>.md`.
  - The evidence tags ([PR] / [AG] / [LD] / [EX] / [LORE], ⚑ for inflated claims) and the house style: plain
    English, short bullets, tables for numbers.
  - "Reply in 150 words or fewer" so the main chat stays small. The detail goes in the file.
- **The main chat** reads the part files, writes the summary and the "what changes" lists, and assembles one
  report.

## 2. Find papers without web searches: scholarly APIs (plain fetches)

| API | Good for | Example |
|---|---|---|
| Crossref | Titles, DOIs, journals. Reliable, no quota trouble | `https://api.crossref.org/works?query=muskellunge+spawning&rows=20` |
| Europe PMC | Full-text search of open papers; abstracts | `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query="moon phase" AND fish&format=json` |
| OpenAlex | Search, abstracts, whether a free copy exists | `https://api.openalex.org/works?search=walleye+moon` ; `https://api.openalex.org/works/doi:10.1139/f77-213` |
| Semantic Scholar | Search, open PDFs, and **citation contexts**: the sentences other papers wrote about a paywalled paper | `https://api.semanticscholar.org/graph/v1/paper/DOI:10.1139/f77-213/citations?fields=title,year,contexts` |
| CORE | Repository copies of papers | `https://api.core.ac.uk/` |
| archive.org | Books and old magazines | `https://archive.org/advancedsearch.php?q=solunar&fl[]=identifier,title&output=json` |
| Library of Congress (Chronicling America) | Old newspapers (Knight's 1936 column came from here) | `https://www.loc.gov/` |

**Watch the quotas.** With several agents running at once, OpenAlex used up its daily quota and Semantic
Scholar returned "429 Too Many Requests." Crossref and Europe PMC held up. Tell agents to fall back to those
two, and avoid running two research sessions at the same time if you can.

## 3. Get around dead links and blocked pages, legitimately

- **Wayback Machine:**
  - One page: `https://archive.org/wayback/available?url=<url>`
  - Every archived page on a site, filtered by a word (this found the Musky Hunter "Moon Secrets" text,
    catfish1.com threads and Crappie USA results):
    `https://web.archive.org/cdx/search/cdx?url=muskyhunter.com/*&filter=original:.*moon.*&output=json&limit=200`
- **Author and lab pages often host the PDF of a paywalled paper.** The Arlinghaus lab site (ifishman.de) had
  Kuparinen 2010, Arlinghaus 2017, Landsman 2015, Nakayama 2018 and Heermann 2013.
- **University repositories and agency hosts:** UW Digital Collections (Beard 1982), MN DNR's file server (the
  Bozek muskie diet paper), and thesis repositories.
- **Citation contexts** (Semantic Scholar, above) tell you what a closed paper found, from how others quote it.
  Lester 2004's refit is how Ryder 1977 got resolved.
- **Don't bypass anything:** no Cloudflare or bot-check workarounds, no logins, no paywalls. When blocked, the
  agent writes the item into a "Needs the user" list with the exact URL, for you to open yourself.
- **Usually blocked:** HathiTrust, Wiley, OUP (the AFS journals), ScienceDirect, BioOne, and forums behind the
  "Tollbit" paywall redirect (catfish1, WalleyeCentral, ohiogamefishing). The Wayback Machine sometimes has
  older forum threads.

## 4. Use public data instead of opinions

Large datasets turned out to be the most useful thing to reach. They are fetches, not searches. Many websites
load their tables from a JSON endpoint that you can call directly:

| Source | What | How |
|---|---|---|
| B.A.S.S. | Tournament day-by-day results | WordPress JSON: `bassmaster.com/wp-json/wp/v2/tournament` and `/wp-json/data/v1/tournament/daily-results?...` |
| Major League Fishing (BFL, Toyota) | Results | `majorleaguefishing.com/api/results?...`. Its robots.txt asks for 15 s between requests, so a full pull takes hours |
| Masters Walleye Circuit, AIM, Winnebago Walleye Series | Walleye results | WordPress media list of result PDFs; results pages |
| Florida TrophyCatch | 17,000 dated trophy bass, plus panfish | The "Search Catches" page's JSON endpoint (`license.gooutdoorsflorida.com/Angler/SearchCatches/CatchSearch`) |
| Texas ShareLunker | Every entry | The archive page's "Download CSV" |
| Michigan DNR Master Angler | Dated trophy entries, all species | Annual PDF reports |
| OSF (Escanaba Lake creel) | Trip-level creel data behind a published paper | `osf.io/kecb2` |
| Cornell KNB (Oneida Lake) | 65 years of gill-net sets | `knb.ecoinformatics.org` |
| State regulations | Season rules | Agency PDFs and eRegulations pages |

**Practical rules:**
- **Be polite:** about 1 request a second at most, follow robots.txt crawl delays, and stop on a 403, 429 or
  bot challenge.
- **PDFs:** Git Bash has `pdftotext` (`pdftotext -layout file.pdf out.txt`). Python is 3.14 with the standard
  library only, no pandas, so analysis scripts use only the standard library.
- **Disk:** save raw downloads, parse them to small CSVs, then delete the bulky raw files and note in a README
  how to re-fetch them. A folder `README.md` lists every source URL.
- **Privacy:** hash or drop angler names in saved data.
- **Check claims against data:** re-run published numbers when the data exist, and use tests that keep
  same-date catches together. Tournaments and weekends create fake significance otherwise.

## 5. Things not to do

- **Don't send searches through the fetch tool.** Fetching Google, Bing or DuckDuckGo result pages to get
  around the cap counts as circumventing it. YouTube's own search page was used to find video IDs.
- **YouTube captions:** plain downloads came back empty because they need a token from YouTube's player. The
  video agent read captions by opening each video in the app's built-in browser pane (not signed in). Decide
  whether you're comfortable with that before asking for it again.
- **Don't send your email address to any API.** Some APIs ask for one for faster service; the agents went
  without.

## 6. A preamble to paste into each research agent's prompt

> **Search budget: at most N WebSearch calls for you.** All agents share one session-wide cap of about 200,
> so overspending starves the others. WebFetch and curl don't count: use them heavily. Do NOT scrape
> Google/Bing/DuckDuckGo through WebFetch or curl to get around the cap. Find papers through scholarly APIs:
> Crossref (`https://api.crossref.org/works?query=...`), Europe PMC REST, OpenAlex
> (`https://api.openalex.org/works?search=...`), Semantic Scholar
> (`https://api.semanticscholar.org/graph/v1/paper/search?query=...&fields=title,year,abstract,openAccessPdf,externalIds`),
> CORE; archive.org advanced search for books. If OpenAlex or Semantic Scholar are rate-limited, use Crossref
> and Europe PMC. Use the Wayback Machine (CDX API) for dead links and old forum threads, and author or lab
> pages for paywalled papers. Do not bypass bot checks, Cloudflare challenges, logins or paywalls; record them.
> You cannot ask the user anything; put such items in a "Needs the user" list. Be polite to sites: about 1
> request per second, follow robots.txt, stop on 403 or 429. Keep downloads small; delete bulky raw files once
> parsed. Write findings to `<output file>`; when done, reply in 150 words or fewer with the key findings and the
> number of WebSearch calls you used.

## 7. Record what the session used

`reference_only/research/source-inventory/` keeps a running, de-duplicated tally of sources and datasets
across research chats, for marketing copy. At the end of a research session:
- Add the new report files to `REPORTS` in `inventory.py` and run `python inventory.py` from that folder.
- Add any datasets analysed, the web-search count and the species covered to `RESOURCE_COUNTS.md`.

## Search use in the 2026-10-05 session (for reference)

| Agent | Budget | Used |
|---|---|---|
| Bass, crappie and catfish tournaments | 20 | 5 |
| Walleye tournaments | 15 | 4 |
| Bass, crappie and sunfish literature | 25 | 13 |
| Catfish, night sampling, general items | 25 | 22 |
| Pike, muskie, Escanaba | 20 | 10 |
| Walleye and perch | 25 | 16 |
| Trout | 20 | 17 |
| Videos | 10 | 1 |
| Muskie regulations | 25 | 4 |
| Muskie pre-spawn science | 25 | 15 |
| Muskie pre-spawn, southern waters | 25 | 21–22 |
| **Total** | 235 | **about 130** |

The agents that leaned on data endpoints and agency PDFs (tournaments, regulations) used the fewest searches.
The agents chasing scattered literature and forum claims used the most.
