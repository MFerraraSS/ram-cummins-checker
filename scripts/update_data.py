#!/usr/bin/env python3
"""Daily market-data updater for the Ram Cummins Tiered Market Checker.

What it does
------------
Fetches public asking-price signals (CarGurus average asking price by model
year for the Ram 2500, the same source the Dec 2026 baseline came from),
recomputes the asking-price drift index vs. the baseline stored in
data.json, tries to capture recent retail auction results from Cars & Bids'
public Ram 2500 results page, and rewrites ONLY the `pulse` section (plus
meta.lastUpdated) of data.json.

Fail-safe contract
------------------
- If a fetch or parse fails, or the parsed numbers look implausible, the
  previous data.json is left completely untouched and the script exits 0
  (so a scheduled job does not fail loudly over a transient block) unless
  --strict is passed.
- Writes are atomic (temp file + rename) and the new JSON is validated
  before it replaces the old one.
- Plain GETs of public pages only. No login, no cookies, no form posts.
  robots.txt is checked per host and disallowed paths are skipped.
  One request per page, identifiable User-Agent. Do not raise the
  frequency beyond daily; that is all the market signal justifies.

Honest limits
-------------
- CarGurus (and most listing sites) change their page markup and may
  block automated requests at any time. When that happens this script
  keeps the last good snapshot and the checker keeps working; the
  "updated" date in the app simply stops advancing until the parser is
  fixed or the block lifts.
- Auction pages are JavaScript-heavy; sold results are captured only
  when they appear in the plain HTML. Wholesale/fleet auction prices are
  deliberately not collected.
- Asking prices are a drift signal, not sale prices. The valuation
  matrix itself only changes when a human re-runs the research.

Usage
-----
  python3 scripts/update_data.py              # live update
  python3 scripts/update_data.py --dry-run    # fetch+parse, print, no write
  python3 scripts/update_data.py --fixture fixtures/cargurus-sample.html
                                              # parse a saved page, no network
  python3 scripts/update_data.py --data path/to/data.json
"""
import argparse
import datetime
import json
import os
import re
import sys
import tempfile
import urllib.request
import urllib.robotparser
from urllib.parse import urlparse

USER_AGENT = "RamCumminsChecker/1.0 (daily market snapshot; contact via project repo)"
TIMEOUT = 25

# Public pages. CarGurus year pages follow the pattern used in the research
# (base: https://www.cargurus.com/Cars/l-Used-RAM-2500-d2102).
CARGURUS_URLS = {
    "2014": "https://www.cargurus.com/Cars/l-Used-2014-RAM-2500-d2102",
    "2015": "https://www.cargurus.com/Cars/l-Used-2015-RAM-2500-d2102",
    "2016": "https://www.cargurus.com/Cars/l-Used-2016-RAM-2500-d2102",
    "2017": "https://www.cargurus.com/Cars/l-Used-2017-RAM-2500-d2102",
    "2018": "https://www.cargurus.com/Cars/l-Used-2018-RAM-2500-d2102",
}
CARGURUS_BASE_URL = "https://www.cargurus.com/Cars/l-Used-RAM-2500-d2102"
AUCTION_URL = "https://carsandbids.com/search/ram/2500"

MIN_SANE_AVG = 8000
MAX_SANE_AVG = 70000
MAX_SANE_DRIFT = 0.30  # refuse to publish a >30% jump; that is a parse error, not a market move


def log(msg):
    print(f"[update_data] {msg}", flush=True)


def robots_allows(url):
    """Best-effort robots.txt check. If robots.txt itself is unreachable,
    proceed (standard practice); if it disallows us, skip the fetch."""
    parsed = urlparse(url)
    rp = urllib.robotparser.RobotFileParser()
    rp.set_url(f"{parsed.scheme}://{parsed.netloc}/robots.txt")
    try:
        rp.read()
    except Exception:
        return True
    try:
        return rp.can_fetch(USER_AGENT, url)
    except Exception:
        return True


def fetch(url):
    if not robots_allows(url):
        raise RuntimeError(f"robots.txt disallows {url}")
    req = urllib.request.Request(url, headers={
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
    })
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        charset = resp.headers.get_content_charset() or "utf-8"
        return resp.read().decode(charset, errors="replace")


def parse_average_price(html, year=None):
    """Extract an average asking price from a CarGurus-style page.

    CarGurus serves ONE all-years page no matter which year is in the URL,
    and the first "average price" on it belongs to the newest model year
    (~$56k for a 2025). Grabbing that for every year is exactly the bug
    this guards against: when `year` is given, only that year's own row
    counts -- the FAQ line "Model Year: 2015, Current Avg. Price: $26,046"
    or the table row "2015 $26,046 $25,309 - $27,375". The generic
    first-average fallback is only for year-less test fixtures.
    Returns int dollars or None."""
    text = re.sub(r"<[^>]+>", " ", html)
    text = re.sub(r"\s+", " ", text)
    if year:
        y = re.escape(str(year))
        patterns = [
            r"Model Year:?\s*" + y + r"\b[^$]{0,60}\$([\d,]{4,7})",
            r"\b" + y + r"\s+\$([\d,]{4,7})\s+\$[\d,]{4,7}",
            r'"(?:year|modelYear)"\s*:\s*"?' + y + r'"?[^}]{0,120}?"(?:averagePrice|avgPrice)"\s*:\s*"?([\d,]{4,7})',
        ]
    else:
        patterns = [
            r"average price[^$]{0,80}\$([\d,]{4,7})",
            r"avg\.?\s*price[^$]{0,80}\$([\d,]{4,7})",
            r"\$([\d,]{4,7})[^.]{0,60}average price",
            r'"averagePrice"\s*:\s*"?([\d,]{4,7})',
            r'"avgPrice"\s*:\s*"?([\d,]{4,7})',
        ]
    for pat in patterns:
        for m in re.finditer(pat, text, re.IGNORECASE):
            try:
                val = int(m.group(1).replace(",", ""))
            except ValueError:
                continue
            if MIN_SANE_AVG <= val <= MAX_SANE_AVG:
                return val
    return None


def parse_auction_results(html, limit=10):
    """Best-effort extraction of sold results from a public auction page.
    Only keeps entries that clearly pair a Ram 2500/3500 Cummins-era truck
    with a plausible retail price. Returns [] when nothing parseable is
    present (common: the page needs JavaScript)."""
    text = re.sub(r"<[^>]+>", " ", html)
    text = re.sub(r"\s+", " ", text)
    results = []
    pat = re.compile(
        r"(20(?:1[3-8]))\s+Ram\s+(2500|3500)\b[^$]{0,120}?\$([\d,]{4,7})",
        re.IGNORECASE)
    seen = set()
    for m in pat.finditer(text):
        price = int(m.group(3).replace(",", ""))
        if not (8000 <= price <= 90000):
            continue
        key = (m.group(1), m.group(2), price)
        if key in seen:
            continue
        seen.add(key)
        results.append({
            "year": int(m.group(1)),
            "model": int(m.group(2)),
            "price": price,
            "source": "Cars & Bids public results page",
            "captured": datetime.date.today().isoformat(),
        })
        if len(results) >= limit:
            break
    return results


def compute_drift(baseline_by_year, current_by_year):
    """Mean per-year % change for years present in both. None if <3 years."""
    changes = []
    for year, base in baseline_by_year.items():
        cur = current_by_year.get(year)
        if base and cur:
            changes.append(cur / base - 1.0)
    if len(changes) < 3:
        return None
    return sum(changes) / len(changes)


def atomic_write_json(path, obj):
    directory = os.path.dirname(os.path.abspath(path))
    fd, tmp = tempfile.mkstemp(dir=directory, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(obj, f, indent=2)
            f.write("\n")
        with open(tmp, encoding="utf-8") as f:
            json.load(f)  # validate before replacing
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    here = os.path.dirname(os.path.abspath(__file__))
    ap.add_argument("--data", default=os.path.join(here, "..", "data.json"))
    ap.add_argument("--dry-run", action="store_true", help="fetch/parse and print, do not write")
    ap.add_argument("--fixture", help="parse this saved HTML file instead of fetching (all years use it; test mode)")
    ap.add_argument("--strict", action="store_true", help="exit non-zero when no update could be made")
    args = ap.parse_args(argv)

    data_path = os.path.normpath(args.data)
    with open(data_path, encoding="utf-8") as f:
        data = json.load(f)
    baseline = data.get("baselineAsking", {}).get("byYear", {})

    current = {}
    if args.fixture:
        with open(args.fixture, encoding="utf-8", errors="replace") as f:
            html = f.read()
        val = parse_average_price(html)
        # Prefer each year's own row when the fixture has them; otherwise
        # apply the generic fixture value to every baseline year so the
        # drift math can be exercised end to end without the network.
        for year, base in baseline.items():
            if base:
                year_val = parse_average_price(html, year)
                if year_val or val:
                    current[year] = year_val or val
        if not current:
            log("fixture: no average price found; keeping previous data")
            return 1 if args.strict else 0
        auction = parse_auction_results(html)
    else:
        # CarGurus serves the same all-years page for every year URL, so
        # fetch it once and read each year's own row out of it.
        try:
            html = fetch(CARGURUS_BASE_URL)
            for year in sorted(CARGURUS_URLS):
                val = parse_average_price(html, year)
                if val:
                    current[year] = val
                    log(f"{year}: average asking ${val:,}")
                else:
                    log(f"{year}: no average price row parsed (markup change?)")
        except Exception as e:  # network, robots, HTTP errors: fail safe
            log(f"base page fetch failed ({e}); trying per-year pages")
        if len(current) < 3:
            for year, url in sorted(CARGURUS_URLS.items()):
                if year in current:
                    continue
                try:
                    val = parse_average_price(fetch(url), year)
                    if val:
                        current[year] = val
                        log(f"{year}: average asking ${val:,}")
                except Exception as e:
                    log(f"{year}: fetch failed ({e}); skipping")
        auction = []
        try:
            auction = parse_auction_results(fetch(AUCTION_URL))
            log(f"auction results captured: {len(auction)}")
        except Exception as e:
            log(f"auction fetch failed ({e}); keeping previous results")

    drift = compute_drift(baseline, current)
    if drift is None:
        log("fewer than 3 model years parsed; keeping previous data untouched")
        return 1 if args.strict else 0
    if abs(drift) > MAX_SANE_DRIFT:
        log(f"drift {drift:+.1%} exceeds sanity limit; treating as parse error, keeping previous data")
        return 1 if args.strict else 0

    today = datetime.date.today().isoformat()
    asking = dict(data.get("pulse", {}).get("askingByYear", {}))
    asking.update(current)
    new_pulse = {
        "lastUpdated": today,
        "askingByYear": asking,
        "driftPct": round(drift, 4),
        "driftNote": ("Asking-price drift vs the Dec 18, 2026 baseline, from CarGurus average "
                      "asking prices by model year. The checker applies it as a separate labeled line."),
        "auctionResults": auction or data.get("pulse", {}).get("auctionResults", []),
        "status": "updated",
    }
    log(f"drift vs baseline: {drift:+.2%} across {len(current)} model years")

    if args.dry_run:
        log("dry-run: would write pulse = " + json.dumps(new_pulse))
        return 0

    data["pulse"] = new_pulse
    data.setdefault("meta", {})["lastUpdated"] = today
    atomic_write_json(data_path, data)
    log(f"wrote {data_path} (lastUpdated {today})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
