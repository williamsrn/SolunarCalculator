"""Build data/references.json (the References page) from the research source inventory.

Reads reference_only/research/source-inventory/sources.csv (made by inventory.py there), finds the
report lines that cite each source, cleans the best one into a readable citation, and writes
one entry per source. Rerun after new research (run inventory.py first so sources.csv is current):

    python tools/build_references.py

Pure standard library. Citations are bibliographic text only (authors, year, title, publisher).
When no usable line is found, a fallback citation is built from the URL (no web fetching).
"""
import csv, json, pathlib, random, re, sys, collections, datetime
from urllib.parse import unquote, urlparse

ROOT = pathlib.Path(__file__).resolve().parent.parent
INV = ROOT / "reference_only" / "research" / "source-inventory"
RESEARCH = INV.parent
OUT = ROOT / "data" / "references.json"

sys.path.insert(0, str(INV))
import inventory as inv  # REPORTS list, key_of() and URL_RE: keeps keys identical to sources.csv

TYPE_OF = {
    "Peer-reviewed papers": "peer",
    "Theses and dissertations": "thesis",
    "Government agency reports, data and regulations": "agency",
    "Public datasets and results databases": "dataset",
    "University, extension, nonprofit and reference sites": "edu",
    "Books and historical archives": "book",
    "Magazines, news, guides and expert articles": "media",
    "Videos": "video",
    "Forums, blogs and app/marketing pages": "web",
}

# The page lists published research and data only. Sources that just informed the algorithm
# (magazines and news, expert and reference sites, videos, forums, blogs, app pages) are
# skipped here; they still count in RESOURCE_COUNTS.md and on the About page.
EXCLUDE_CATEGORIES = {"Videos", "Forums, blogs and app/marketing pages",
                      "Magazines, news, guides and expert articles",
                      "University, extension, nonprofit and reference sites"}

# Topic ids, names and order are kept from the page's original sample file.
TOPICS = [
    {"id": "moon", "name": "Moon and sun", "about": "Moon phase, solunar periods, moonlight at night, sunrise and sunset."},
    {"id": "seasons", "name": "Seasonal patterns and activity by species", "about": "Where fish are and how well they bite in each seasonal phase."},
    {"id": "weather", "name": "Weather: fronts, pressure and wind"},
    {"id": "night", "name": "Night fishing"},
    {"id": "lakes", "name": "Lakes: turnover, oxygen and water quality"},
    {"id": "data", "name": "Fish survey data and agencies"},
]
TYPES = [
    {"id": "peer", "name": "Peer-reviewed"},
    {"id": "thesis", "name": "Thesis"},
    {"id": "agency", "name": "Agency report"},
    {"id": "dataset", "name": "Dataset"},
    {"id": "book", "name": "Book / archive"},
]


def topic_of_file(f):
    """Topic for a report file path (relative to reference_only/research/)."""
    n = f.replace("\\", "/")
    base = n.split("/")[-1]
    top = n.split("/")[0]
    if base.startswith("research-moon") or top.startswith("moon-"):
        return "moon"
    if (re.match(r"research-(bass|catfish|panfish|percids-esocids|trout|new-species)\.md$", base)
            or base.startswith("research-phase-activity-") or base.startswith("research-muskie-prespawn")
            or top.startswith("phase-") or top.startswith("muskie-prespawn")):
        return "seasons"
    if base == "research-weather-fronts.md" or base.startswith("research-wind") or top.startswith("wind"):
        return "weather"
    if base in ("research-night-feeding.md", "research-night-angler-pass.md"):
        return "night"
    if base == "research-turnover.md":
        return "lakes"
    return "data"


# ---------------------------------------------------------------- cleaning

TAG_RE = re.compile(r"\[(?:[A-Z]{1,4}\d{1,3}[a-z]?|PR|AG|LD|EX|LORE|DATA|MIX)\]\s*[:.]?\s*")
LEAD_RE = re.compile(r"^\s*(?:[-*+]\s+|\d{1,3}[.)]\s+|#+\s*)+")
LABEL_RE = re.compile(r"^\s*(?:[A-Z]{1,4}\d{1,3}[a-z]?)[.:)]\s+")      # "BU7. ", "C11. "
TRAIL_NOTE_RE = re.compile(
    r"\s*(?:[—–-]+\s*)?[(*_\[]*\s*(?:study|search summary(?: only)?|abstract only|snippet|blog/forum[^)]*|"
    r"magazine,? n\.d\.|n\.d\.|scanned[^)]*|blocked|paywalled|pdf|not fetched|PR|AG|EX|LORE|LD)\s*[)*_\]]*[.;,]?\s*$",
    re.I)

SPACE_RE = re.compile(r"\s+")
NOTE_WORDS = (r"snippet|abstract|search summary|summary only|blog|forum|magazine|n\.d\.|scanned|study|blocked|"
              r"not fetched|paywall|403|read via|copy|pdf|HTML|full text|page images|mirror|press release|"
              r"secondary|via search|search result|login|redirect|extractable|video only|JavaScript|annual only|open|ongoing")
NOTE_PAREN_RE = re.compile(r"\s*\((?:[^()]*\b(?:%s)\b[^()]*)(?:\)|$)\s*[.;,]?\s*$" % NOTE_WORDS, re.I)


def clean_line(line):
    s = line
    s = inv.URL_RE.sub(" ", s)
    s = s.replace("⚑", " ").replace("�", "–")
    s = re.sub(r"[\s–�-]*>\s*\d\.\d\.co;\d\S*", " ", s, flags=re.I)   # tail of a DOI cut at "<" or ">"
    s = re.sub(r"\[[A-Za-z][A-Za-z ,;/-]{1,40}\]", " ", s)          # [thesis], [LORE, search snippet only]
    s = LEAD_RE.sub("", s)
    s = TAG_RE.sub(" ", s)
    s = LABEL_RE.sub("", s)
    s = re.sub(r"\[([^\]]*)\]\(\s*\)", r"\1", s)              # [text]() -> text
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)              # [text](url) -> text
    s = re.sub(r"[`*]+", "", s)
    s = re.sub(r"(?<!\w)_+|_+(?!\w)", "", s)
    s = s.replace("<>", " ")
    s = SPACE_RE.sub(" ", s).strip()
    for _ in range(4):                                          # peel stacked trailing notes
        s = re.sub(r"[\s;:,—–-]+$", "", s)
        t = TRAIL_NOTE_RE.sub("", s).strip()
        t = NOTE_PAREN_RE.sub("", t).strip()
        t = re.sub(r"[\s.;,]+(?:and|or|&|plus)$", "", t).strip()
        t = re.sub(r"\s*[—–]\s*(?:agency|magazine|study|forum|blog|video|book|dataset|news|expert)(?: article| report| site)?[.)]*$", "", t, flags=re.I).strip()
        t = re.sub(r"[\s·|]+$", "", t)
        t = re.sub(r"[\s.;,]*(?:and\s+)?[—–]\s*[\w/ ,.]{0,40}\b(?:agency|magazine|guide|blog|study|forum|video|book|n\.d\.)\b[\w/ ,.;(]*$", "", t, flags=re.I).strip()
        if t == s:
            break
        s = t
    s = re.sub(r"\s*[;:,—–-]+\s*$", "", s).strip()
    s = re.sub(r"\s+([,.;:)])", r"\1", s)
    s = re.sub(r"\(\s+", "(", s)
    s = re.sub(r"(?:\s*[—–-]\s*){2,}", " – ", s)
    s = re.sub(r"\s*—\s*$", "", s)
    s = SPACE_RE.sub(" ", s).strip(" \t-–—;:,")
    return s


def quote_prose(s):
    """True when the text carries a long quotation (source prose, not a title)."""
    for q in re.findall(r"[\"“]([^\"”]+)[\"”]", s):
        if len(q.split()) > 22:
            return True
    return False


def score_line(raw, cleaned):
    """Higher is a better reference line. None when unusable."""
    n = len(cleaned)
    if n < 18 or n > 330 or not re.search(r"[A-Za-z]{4}", cleaned):
        return None
    if quote_prose(cleaned) or re.search(r"\b403\b|JavaScript|login|not extractable", cleaned):
        return None
    if re.match(r"^(?:[A-Z]{2}(?:\s*/\s*[A-Z]{2,3})*)\s*(?:\([^)]*\))?\s*:?$", cleaned):  # "KS (blocked):"
        return None
    sc = 0
    stripped = raw.lstrip()
    if re.match(r"^(?:[-*+]|\d{1,3}[.)])\s+", stripped) or re.match(r"^\[?[A-Z]{1,4}\d{1,3}", stripped):
        sc += 3                                              # reference-list line
    if stripped.startswith("|"):
        sc -= 3                                              # table cell
    if re.search(r"\b(?:19|20)\d\d\b", cleaned):
        sc += 3
    if re.search(r"[\"“][^\"”]{12,}[\"”]|\*[^*]{12,}\*", raw):
        sc += 2                                              # a quoted/italic title
    if re.search(r"\b[A-Z][a-z]+,? (?:[A-Z]\.? ?){1,3}|\bet al\b|\b[A-Z][a-z]+ (?:&|and) [A-Z][a-z]+", cleaned):
        sc += 2                                              # authors
    if 40 <= n <= 220:
        sc += 2
    if n > 180:
        sc -= 4                                              # long: probably a prose sentence
    if cleaned.startswith("("):
        sc -= 4
    if re.match(r"^[a-z]", cleaned):
        sc -= 3                                              # starts mid-sentence
    if len(inv.URL_RE.findall(raw)) > 2:
        sc -= 2                                              # many sources on one line
    if len(inv.URL_RE.findall(raw)) == 2:
        sc -= 1
    if re.search(r"\b(?:403|blocked|paywall|example|not found|returns|did not download|not watched|not retrievable)\b", cleaned, re.I):
        sc -= 4                                              # access notes, not citations
    if re.search(r"\b(?:we |I |our |this (?:report|chat)|the model|Solunar)\b", cleaned):
        sc -= 3                                              # our own commentary
    return sc


# ---------------------------------------------------------------- fallback

HOST_NAMES = {
    "in-fisherman.com": "In-Fisherman", "gameandfishmag.com": "Game & Fish", "outdoorlife.com": "Outdoor Life",
    "fieldandstream.com": "Field & Stream", "doi.org": "DOI", "youtube.com": "YouTube video",
    "youtu.be": "YouTube video", "pmc.ncbi.nlm.nih.gov": "PubMed Central",
    "dnr.wisconsin.gov": "Wisconsin DNR", "dnr.state.mn.us": "Minnesota DNR",
    "files.dnr.state.mn.us": "Minnesota DNR", "michigan.gov": "Michigan DNR", "iowadnr.gov": "Iowa DNR",
    "bassmaster.com": "Bassmaster", "majorleaguefishing.com": "Major League Fishing",
    "wikipedia.org": "Wikipedia", "fws.gov": "U.S. Fish & Wildlife Service", "usgs.gov": "USGS",
    "pubs.usgs.gov": "USGS", "archive.org": "Internet Archive", "tpwd.texas.gov": "Texas Parks & Wildlife",
    "mdc.mo.gov": "Missouri Dept. of Conservation", "ohiodnr.gov": "Ohio DNR",
}


def host_label(url):
    host = inv.host_of(url)
    for h, name in HOST_NAMES.items():
        if host == h or host.endswith("." + h):
            return name
    parts = host.split(".")
    core = parts[-2] if len(parts) >= 2 and parts[-1] in ("com", "org", "net", "gov", "edu", "ca", "uk", "de", "us", "io", "co") \
        else parts[0]
    if len(parts) >= 3 and parts[-2] in ("co", "com", "gov", "org", "edu", "ac"):
        core = parts[-3]
    return core.replace("-", " ").title() if len(core) > 3 else core.upper()


GENERIC_SLUGS = {"index", "papers", "messages", "surveys", "reports", "home", "default", "search", "main",
                 "bibliography", "releases", "records", "articles", "data", "news", "fishingguide"}


def fallback_citation(key, url):
    if key.startswith("doi:"):
        return f"DOI {key[4:]}"
    path = unquote(urlparse(url).path).strip("/")
    segs = [p for p in path.split("/") if p]
    slug = ""
    for seg in reversed(segs):
        seg = re.sub(r"\.(html?|php|aspx?|pdf|cfm|jsp)$", "", seg, flags=re.I)
        if re.fullmatch(r"[\d\W_]+", seg) or len(seg) < 4:
            continue                                         # bare ids
        if seg.lower() in GENERIC_SLUGS:
            continue
        slug = seg
        break
    host = host_label(url)
    if slug:
        words = re.sub(r"[-_+]+|%20", " ", slug)
        words = re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])", " ", words)
        words = SPACE_RE.sub(" ", words).strip()
        words = words[:1].upper() + words[1:]
        return f"{host}: {words}"
    return f"{host}: {inv.host_of(url)}"


# ---------------------------------------------------------------- main

def norm_key(url):
    return inv.key_of(url)[0]


def main():
    rows = list(csv.DictReader(open(INV / "sources.csv", encoding="utf-8", newline="")))
    total_rows = len(rows)
    rows = [r for r in rows if r["category"] not in EXCLUDE_CATEGORIES]
    print(f"skipped {total_rows - len(rows)} of {total_rows} sources (magazines, expert/reference sites, videos, forums, blogs, app pages)")
    wanted = {r["key"] for r in rows}

    # key -> list of (file, raw line); scan every report file the inventory knows plus any in sources.csv
    files = []
    seen = set()
    for _, f in inv.REPORTS:
        if f not in seen:
            seen.add(f); files.append(f)
    for r in rows:
        for f in r["files"].split(";"):
            f = f.strip()
            if f and f not in seen:
                seen.add(f); files.append(f)
    lines_for = collections.defaultdict(list)
    for f in files:
        p = RESEARCH / f
        if not p.exists():
            print(f"warning: report file not found: {f}", file=sys.stderr)
            continue
        for line in p.read_text(encoding="utf-8", errors="replace").splitlines():
            for raw in inv.URL_RE.findall(line):
                if any(t in raw.lower() for t in inv.TOOLS):
                    continue
                k = norm_key(raw)
                if k in wanted:
                    lines_for[k].append(line)

    sources, fallbacks = [], []
    for r in rows:
        key, url = r["key"], r["url"]
        best, best_sc = None, None
        for line in lines_for.get(key, []):
            c = clean_line(line)
            sc = score_line(line, c)
            if sc is not None and (best_sc is None or sc > best_sc):
                best, best_sc = c, sc
        fb = best is None or best_sc < 4
        if fb:
            best = fallback_citation(key, url)
            fallbacks.append(best)
        m = re.search(r"\b((?:19|20)\d\d)\b", best)
        topics = []
        for f in r["files"].split(";"):
            t = topic_of_file(f.strip())
            if t not in topics:
                topics.append(t)
        topics.sort(key=lambda t: [x["id"] for x in TOPICS].index(t))
        sources.append({"citation": best, "url": url, "type": TYPE_OF[r["category"]],
                        "topics": topics, "year": int(m.group(1)) if m else None})

    order = [t["id"] for t in TOPICS]
    sources.sort(key=lambda s: (order.index(s["topics"][0]), s["citation"].lower(), s["url"] or ""))

    out = ['{', f'  "generated": "{datetime.date.today().isoformat()}",', '  "topics": [']
    out += [("    " + json.dumps(t, ensure_ascii=False) + ("," if i < len(TOPICS) - 1 else "")) for i, t in enumerate(TOPICS)]
    out += ['  ],', '  "types": [']
    out += [("    " + json.dumps(t, ensure_ascii=False) + ("," if i < len(TYPES) - 1 else "")) for i, t in enumerate(TYPES)]
    out += ['  ],', '  "sources": [']
    out += [("    " + json.dumps(s, ensure_ascii=False) + ("," if i < len(sources) - 1 else "")) for i, s in enumerate(sources)]
    out += ['  ]', '}']
    OUT.write_text("\n".join(out) + "\n", encoding="utf-8")

    # report
    print(f"{len(sources)} sources (sources.csv rows: {len(rows)}); wrote {OUT} ({OUT.stat().st_size/1024:.0f} KB)")
    tc = collections.Counter(s["type"] for s in sources)
    print("by type:", ", ".join(f"{t['id']} {tc[t['id']]}" for t in TYPES))
    pc = collections.Counter(t for s in sources for t in s["topics"])
    print("by topic (a source can have several):", ", ".join(f"{t['id']} {pc[t['id']]}" for t in TOPICS))
    print(f"fallback citations: {len(fallbacks)}")
    rnd = random.Random(1)
    for c in rnd.sample(fallbacks, min(15, len(fallbacks))):
        print("   fallback:", c)
    print("20 random citations:")
    for s in rnd.sample(sources, min(20, len(sources))):
        print("   ", s["citation"])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
