#!/usr/bin/env python3
"""Pre-fetch academic journal feeds and topic queries into assets/data/papers-cache.json."""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import email.utils
import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
FEEDS_PATH = ROOT_DIR / "_data" / "feeds.yml"
OUTPUT_PATH = ROOT_DIR / "assets" / "data" / "papers-cache.json"

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

EXCLUDED_PROJECT_DOMAINS = (
    "arxiv.org",
    "doi.org",
    "ieee.org",
    "ieeexplore.ieee.org",
    "sagepub.com",
    "journals.sagepub.com",
    "science.org",
    "nature.com",
    "creativecommons.org",
    "w3.org",
    "openreview.net",
    "openalex.org",
    "orcid.org",
    "springer.com",
    "wiley.com",
    "acm.org",
    "purl.org",
)

PRIORITY_PROJECT_DOMAINS = (
    "github.io",
    "sites.google.com",
    "github.com",
    "huggingface.co",
)

URL_RE = re.compile(r"https?://[^\s<>\"'\]\)]+")
ARXIV_ID_RE = re.compile(
    r"https?://(?:www\.)?arxiv\.org/(?:abs|pdf)/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)(?:\.pdf)?",
    re.IGNORECASE,
)
TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")


def parse_feeds_yml(path: Path) -> list[dict[str, str]]:
    """Parse _data/feeds.yml (list of flat key-value maps) using stdlib only."""
    feeds: list[dict[str, str]] = []
    current: dict[str, str] | None = None

    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("- "):
            if current:
                feeds.append(current)
            current = {}
            line = line[2:].strip()
        if current is None or ":" not in line:
            continue
        key, val = line.split(":", 1)
        key = key.strip()
        val = val.strip()
        if len(val) >= 2 and (
            (val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")
        ):
            val = val[1:-1]
        current[key] = val

    if current:
        feeds.append(current)
    return feeds


def clean_text(raw: str, max_len: int = 600) -> str:
    if not raw:
        return ""
    text = html.unescape(TAG_RE.sub(" ", raw))
    text = WS_RE.sub(" ", text).strip()
    if len(text) > max_len:
        return text[: max_len - 1].rstrip() + "…"
    return text


def to_iso_utc(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        ts = float(value)
        if ts > 1e12:
            ts /= 1000.0
        return (
            dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc)
            .strftime("%Y-%m-%dT%H:%M:%SZ")
        )
    raw = str(value).strip()
    if not raw:
        return ""
    # Try ISO-8601 first
    iso_candidate = raw.replace("Z", "+00:00")
    try:
        parsed = dt.datetime.fromisoformat(iso_candidate)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        pass
    # Try RFC 2822
    try:
        parsed = email.utils.parsedate_to_datetime(raw)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (TypeError, ValueError):
        pass
    # Date-only fallback YYYY-MM-DD
    if re.match(r"^\d{4}-\d{2}-\d{2}$", raw):
        return f"{raw}T00:00:00Z"
    return ""


def extract_arxiv_url(text: str, link: str = "") -> str:
    for candidate in (link, text):
        if not candidate:
            continue
        m = ARXIV_ID_RE.search(candidate)
        if m:
            arxiv_id = m.group(1)
            return f"https://arxiv.org/abs/{arxiv_id}"
    return ""


def arxiv_pdf_from_abs(arxiv_url: str) -> str:
    if not arxiv_url:
        return ""
    m = ARXIV_ID_RE.search(arxiv_url)
    if m:
        return f"https://arxiv.org/pdf/{m.group(1)}.pdf"
    return ""


def extract_project_url(text: str) -> str:
    if not text:
        return ""
    candidates: list[str] = []
    for raw_url in URL_RE.findall(text):
        url = raw_url.rstrip(".,;:!?)]}\"'")
        try:
            host = urllib.parse.urlparse(url).netloc.lower()
        except ValueError:
            continue
        if not host:
            continue
        if any(host == d or host.endswith("." + d) for d in EXCLUDED_PROJECT_DOMAINS):
            continue
        candidates.append(url)

    for priority in PRIORITY_PROJECT_DOMAINS:
        for url in candidates:
            host = urllib.parse.urlparse(url).netloc.lower()
            if host == priority or host.endswith("." + priority):
                return url
    return candidates[0] if candidates else ""


def fetch_bytes(url: str, timeout: int = 12) -> bytes:
    import time
    import urllib.error

    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/rss+xml, application/atom+xml, application/xml, application/json, */*",
        },
    )
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            if exc.code == 429 and attempt == 0:
                time.sleep(2.0)
                continue
            raise


def normalize_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", title.lower())


def lookup_arxiv_by_title(title: str, timeout: int = 4) -> str:
    clean_t = re.sub(r"[\":()]+", " ", title).strip()
    if len(clean_t) < 12:
        return ""
    q = urllib.parse.quote(f'ti:"{clean_t}"')
    url = f"https://export.arxiv.org/api/query?search_query={q}&max_results=1"
    try:
        xml_bytes = fetch_bytes(url, timeout=timeout)
        root = ET.fromstring(xml_bytes)
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        entry = root.find("atom:entry", ns)
        if entry is None:
            return ""
        found_title = (entry.findtext("atom:title", default="", namespaces=ns) or "").strip()
        if normalize_title(found_title) != normalize_title(title):
            return ""
        entry_id = (entry.findtext("atom:id", default="", namespaces=ns) or "").strip()
        return extract_arxiv_url(entry_id)
    except Exception:
        return ""


def enrich_item(item: dict[str, Any], allow_arxiv_lookup: bool = False) -> dict[str, Any]:
    raw_blob = f"{item.get('link', '')} {item.get('_raw_summary', '')}"
    arxiv_url = item.get("arxiv_url") or extract_arxiv_url(raw_blob, item.get("link", ""))
    if not arxiv_url and allow_arxiv_lookup and item.get("title"):
        arxiv_url = lookup_arxiv_by_title(item["title"])
    pdf_url = item.get("pdf_url") or (arxiv_pdf_from_abs(arxiv_url) if arxiv_url else "")
    project_url = item.get("project_url") or extract_project_url(item.get("_raw_summary", ""))

    result = {
        "title": item.get("title", "").strip(),
        "link": item.get("link", "").strip(),
        "pubDate": item.get("pubDate", ""),
        "summary": clean_text(item.get("_raw_summary", ""), 600),
        "authors": item.get("authors", "").strip(),
        "arxiv_url": arxiv_url,
        "pdf_url": pdf_url,
        "project_url": project_url,
    }
    if item.get("author_affiliations"):
        result["author_affiliations"] = item["author_affiliations"]
    return result


def parse_rss_or_atom(xml_bytes: bytes) -> list[dict[str, Any]]:
    root = ET.fromstring(xml_bytes)
    tag = root.tag.lower()
    items: list[dict[str, Any]] = []

    atom_ns = "http://www.w3.org/2005/Atom"
    rss_ns = "http://purl.org/rss/1.0/"
    dc_ns = "http://purl.org/dc/elements/1.1/"
    content_ns = "http://purl.org/rss/1.0/modules/content/"

    if tag.endswith("feed"):
        # Atom
        for entry in root.findall(f"{{{atom_ns}}}entry"):
            title = clean_text(entry.findtext(f"{{{atom_ns}}}title", ""), 300)
            link = ""
            pdf_url = ""
            for link_el in entry.findall(f"{{{atom_ns}}}link"):
                href = link_el.attrib.get("href", "")
                rel = link_el.attrib.get("rel", "alternate")
                ltype = link_el.attrib.get("type", "")
                if rel == "alternate" and href and not link:
                    link = href
                if (link_el.attrib.get("title") == "pdf" or ltype == "application/pdf") and href:
                    pdf_url = href
            if not link:
                link = (entry.findtext(f"{{{atom_ns}}}id", "") or "").strip()
            pub_raw = (
                entry.findtext(f"{{{atom_ns}}}published", "")
                or entry.findtext(f"{{{atom_ns}}}updated", "")
            )
            summary = (
                entry.findtext(f"{{{atom_ns}}}summary", "")
                or entry.findtext(f"{{{atom_ns}}}content", "")
            )
            authors = ", ".join(
                a.findtext(f"{{{atom_ns}}}name", "").strip()
                for a in entry.findall(f"{{{atom_ns}}}author")
                if a.findtext(f"{{{atom_ns}}}name", "").strip()
            )
            items.append(
                {
                    "title": title,
                    "link": link,
                    "pubDate": to_iso_utc(pub_raw),
                    "_raw_summary": summary,
                    "authors": authors,
                    "pdf_url": pdf_url,
                }
            )
        return items

    # RSS 2.0 or RSS 1.0 (RDF)
    rss_items = root.findall(".//item")
    if not rss_items:
        rss_items = root.findall(f".//{{{rss_ns}}}item")

    for el in rss_items:
        def get_text(local: str, ns_list: tuple[str, ...] = ("", rss_ns)) -> str:
            for ns_uri in ns_list:
                qname = f"{{{ns_uri}}}{local}" if ns_uri else local
                val = el.findtext(qname)
                if val:
                    return val
            return ""

        title = clean_text(get_text("title"), 300)
        link = get_text("link").strip()
        pub_raw = get_text("pubDate", ("",)) or el.findtext(f"{{{dc_ns}}}date", "")
        summary = (
            get_text("description")
            or el.findtext(f"{{{content_ns}}}encoded", "")
        )
        authors = (
            get_text("author", ("",))
            or el.findtext(f"{{{dc_ns}}}creator", "")
        )
        items.append(
            {
                "title": title,
                "link": link,
                "pubDate": to_iso_utc(pub_raw),
                "_raw_summary": summary,
                "authors": clean_text(authors, 200),
            }
        )
    return items


def fetch_rss_feed(feed: dict[str, str]) -> dict[str, Any]:
    url = feed.get("url", "")
    raw_items: list[dict[str, Any]] = []
    try:
        xml_bytes = fetch_bytes(url, timeout=12)
        raw_items = parse_rss_or_atom(xml_bytes)
    except Exception:
        raw_items = []

    # Fallback to arXiv API when rss.arxiv.org is empty (e.g. weekend) or unavailable
    if not raw_items and "rss.arxiv.org/rss/" in url:
        cat = url.rstrip("/").split("/")[-1]
        api_url = (
            f"https://export.arxiv.org/api/query?search_query=cat:{urllib.parse.quote(cat)}"
            "&sortBy=submittedDate&sortOrder=descending&start=0&max_results=25"
        )
        xml_bytes = fetch_bytes(api_url, timeout=12)
        raw_items = parse_rss_or_atom(xml_bytes)

    allow_lookup = feed.get("category") == "顶刊"
    enriched = [
        enrich_item(it, allow_arxiv_lookup=(allow_lookup and idx < 6))
        for idx, it in enumerate(raw_items[:30])
        if it.get("title")
    ]
    enriched.sort(key=lambda x: x.get("pubDate") or "", reverse=True)
    return {"ok": len(enriched) > 0, "items": enriched}


def fetch_arxiv_topic(feed: dict[str, str]) -> dict[str, Any]:
    query = urllib.parse.quote(feed.get("query", ""))
    api_url = (
        f"https://export.arxiv.org/api/query?search_query={query}"
        "&sortBy=submittedDate&sortOrder=descending&start=0&max_results=25"
    )
    xml_bytes = fetch_bytes(api_url, timeout=12)
    raw_items = parse_rss_or_atom(xml_bytes)
    enriched = [enrich_item(it) for it in raw_items if it.get("title")]
    enriched.sort(key=lambda x: x.get("pubDate") or "", reverse=True)
    return {"ok": len(enriched) > 0, "items": enriched}


def reconstruct_abstract(inv_index: dict[str, list[int]] | None) -> str:
    if not inv_index or not isinstance(inv_index, dict):
        return ""
    words: dict[int, str] = {}
    for word, positions in inv_index.items():
        for pos in positions:
            words[pos] = word
    if not words:
        return ""
    return " ".join(words[i] for i in sorted(words))


def fetch_openalex(feed: dict[str, str]) -> dict[str, Any]:
    source_id = feed.get("source_id", "")
    api_url = (
        f"https://api.openalex.org/works?filter=primary_location.source.id:{source_id}"
        "&sort=publication_date:desc&per-page=25&page=1"
    )
    data = json.loads(fetch_bytes(api_url, timeout=12).decode("utf-8"))
    results = data.get("results") or []
    enriched: list[dict[str, Any]] = []

    for idx, work in enumerate(results):
        title = (work.get("title") or "").strip()
        if not title:
            continue
        link = work.get("doi") or work.get("id") or ""
        pub_date = to_iso_utc(work.get("publication_date") or work.get("created_date"))
        abstract = reconstruct_abstract(work.get("abstract_inverted_index"))
        best_oa = work.get("best_oa_location") or {}
        oa_info = work.get("open_access") or {}
        pdf_url = best_oa.get("pdf_url") or oa_info.get("oa_url") or ""
        author_affiliations: dict[str, list[str]] = {}
        author_names: list[str] = []
        for authorship in (work.get("authorships") or [])[:6]:
            author_name = ((authorship.get("author") or {}).get("display_name") or "").strip()
            if not author_name:
                continue
            author_names.append(author_name)
            insts: list[str] = []
            for inst in authorship.get("institutions") or []:
                inst_name = (inst.get("display_name") or "").strip()
                if not inst_name:
                    continue
                cc = (inst.get("country_code") or "").strip()
                label = f"{inst_name} ({cc})" if cc else inst_name
                if label not in insts:
                    insts.append(label)
            if insts:
                author_affiliations[author_name] = insts
        authors = ", ".join(author_names)
        enriched.append(
            enrich_item(
                {
                    "title": title,
                    "link": link,
                    "pubDate": pub_date,
                    "_raw_summary": abstract,
                    "authors": authors,
                    "author_affiliations": author_affiliations,
                    "pdf_url": pdf_url,
                },
                allow_arxiv_lookup=(idx < 6),
            )
        )

    enriched.sort(key=lambda x: x.get("pubDate") or "", reverse=True)
    return {"ok": len(enriched) > 0, "items": enriched}


def fetch_corl(feed: dict[str, str]) -> dict[str, Any]:
    notes: list[dict[str, Any]] = []
    for year in (2025, 2024):
        url = (
            f"https://api.openreview.net/notes?content.venueid=CoRL.cc/{year}/Conference"
            "&limit=30&sort=cdate:desc"
        )
        try:
            data = json.loads(fetch_bytes(url, timeout=12).decode("utf-8"))
            notes = data.get("notes") or []
            if notes:
                break
        except Exception:
            continue

    if not notes:
        # Fallback to arXiv CoRL papers if OpenReview blocks automated requests
        corl_query = urllib.parse.quote('(co:"CoRL" OR all:"Conference on Robot Learning") AND cat:cs.RO')
        api_url = (
            f"https://export.arxiv.org/api/query?search_query={corl_query}"
            "&sortBy=submittedDate&sortOrder=descending&start=0&max_results=25"
        )
        xml_bytes = fetch_bytes(api_url, timeout=12)
        raw_items = parse_rss_or_atom(xml_bytes)
        enriched_fallback = [enrich_item(it) for it in raw_items if it.get("title")]
        enriched_fallback.sort(key=lambda x: x.get("pubDate") or "", reverse=True)
        return {"ok": len(enriched_fallback) > 0, "items": enriched_fallback}

    enriched: list[dict[str, Any]] = []
    for idx, note in enumerate(notes):
        content = note.get("content") or {}

        def field_val(key: str) -> Any:
            val = content.get(key)
            if isinstance(val, dict) and "value" in val:
                return val["value"]
            return val

        title = str(field_val("title") or "").strip()
        if not title:
            continue
        forum_id = note.get("forum") or note.get("id") or ""
        link = f"https://openreview.net/forum?id={forum_id}" if forum_id else ""
        pdf_url = f"https://openreview.net/pdf?id={forum_id}" if forum_id else ""
        abstract = str(field_val("abstract") or "")
        authors_raw = field_val("authors") or []
        authors = ", ".join(str(a) for a in authors_raw[:6]) if isinstance(authors_raw, list) else str(authors_raw)
        pub_date = to_iso_utc(note.get("pdate") or note.get("cdate") or note.get("tcdate"))

        enriched.append(
            enrich_item(
                {
                    "title": title,
                    "link": link,
                    "pubDate": pub_date,
                    "_raw_summary": abstract,
                    "authors": authors,
                    "pdf_url": pdf_url,
                },
                allow_arxiv_lookup=(idx < 5),
            )
        )

    enriched.sort(key=lambda x: x.get("pubDate") or "", reverse=True)
    return {"ok": len(enriched) > 0, "items": enriched}


def fetch_one_feed(feed: dict[str, str]) -> tuple[str, dict[str, Any]]:
    name = feed.get("name", "unknown")
    ftype = feed.get("type", "rss")
    try:
        if ftype == "openalex":
            return name, fetch_openalex(feed)
        if ftype == "arxiv_topic":
            return name, fetch_arxiv_topic(feed)
        if ftype == "corl":
            return name, fetch_corl(feed)
        return name, fetch_rss_feed(feed)
    except Exception as exc:
        print(f"[warn] failed to fetch {name}: {exc}", file=sys.stderr)
        return name, {"ok": False, "items": []}


def main() -> int:
    feeds = parse_feeds_yml(FEEDS_PATH)
    results: dict[str, dict[str, Any]] = {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        future_map = {pool.submit(fetch_one_feed, feed): feed["name"] for feed in feeds}
        for future in concurrent.futures.as_completed(future_map):
            name = future_map[future]
            try:
                _, payload = future.result()
                results[name] = payload
            except Exception as exc:
                print(f"[warn] unhandled error for {name}: {exc}", file=sys.stderr)
                results[name] = {"ok": False, "items": []}

    ordered_feeds = {feed["name"]: results.get(feed["name"], {"ok": False, "items": []}) for feed in feeds}
    output = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "feeds": ordered_feeds,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(
        json.dumps(output, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    ok_count = sum(1 for v in ordered_feeds.values() if v.get("ok"))
    print(f"Synced {ok_count}/{len(ordered_feeds)} feeds -> {OUTPUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
