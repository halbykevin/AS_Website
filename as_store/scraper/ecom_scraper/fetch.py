"""Fetching pages: plain HTTP by default, optional Playwright for JS sites."""

from __future__ import annotations

import re
import time
import random
import threading
import urllib.robotparser
from urllib.parse import urlparse

import requests
from requests.adapters import HTTPAdapter


class Blocked(Exception):
    """The site answers with a bot challenge instead of its pages.

    That is the site saying no to automated access, so the run stops: there is
    nothing to retry, and every further request is one more the site has asked
    not to get. The way to a catalog behind one is a feed or an allowlist from
    the business, never a way around the challenge."""


_CHALLENGE_TITLE = re.compile(
    r"<title>\s*(Just a moment|Verifying your connection|Attention Required)", re.I
)


_META_CHARSET = re.compile(rb"""<meta[^>]+charset\s*=\s*["']?([A-Za-z0-9_.:-]+)""", re.I)


def decode_page(resp) -> str:
    """The page as text, in the encoding it is actually written in.

    `resp.text` alone is wrong for HTML served without a charset in the header:
    requests then falls back to ISO-8859-1, and every UTF-8 character turns to
    mojibake ("DisplayPort™" -> "DisplayPortâ\\x84¢"). 961souq serves exactly
    that. A browser would read the page's own <meta charset>, so do the same,
    and default to UTF-8 — what HTML that declares nothing is in practice."""
    if "charset=" in resp.headers.get("content-type", "").lower():
        return resp.text
    m = _META_CHARSET.search(resp.content[:8192])
    enc = m.group(1).decode("ascii", "ignore") if m else "utf-8"
    try:
        return resp.content.decode(enc, errors="replace")
    except LookupError:
        return resp.content.decode("utf-8", errors="replace")


def challenge_reason(resp) -> str | None:
    """Why this response is a bot challenge rather than the page, or None."""
    if resp.headers.get("cf-mitigated", "").lower() == "challenge":
        return f"Cloudflare challenge (HTTP {resp.status_code})"
    if resp.status_code in (403, 429, 503):
        head = resp.text[:20000] if resp.text else ""
        if _CHALLENGE_TITLE.search(head) or "cf_chl_opt" in head:
            return f"bot challenge page (HTTP {resp.status_code})"
    return None

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}


class Fetcher:
    """Fetches HTML. Reuses a session, retries, throttles, and (optionally)
    respects robots.txt."""

    def __init__(
        self,
        render: bool = False,
        delay: float = 1.0,
        timeout: int = 30,
        retries: int = 2,
        respect_robots: bool = True,
        headers: dict | None = None,
    ):
        self.render = render
        self.delay = delay
        self.timeout = timeout
        self.retries = retries
        self.respect_robots = respect_robots
        self.session = requests.Session()
        # The default urllib3 pool holds 10 connections per host — fewer than the
        # scraper's worker cap, so extra workers would open/close a connection per
        # request. Size the pool past the cap to keep every worker on keep-alive.
        adapter = HTTPAdapter(pool_connections=4, pool_maxsize=32)
        self.session.mount("http://", adapter)
        self.session.mount("https://", adapter)
        self.session.headers.update(headers or DEFAULT_HEADERS)
        self._robots: dict[str, urllib.robotparser.RobotFileParser] = {}
        # Crawl-delay per host, from robots.txt, and the earliest moment the
        # next request to that host may start — shared by every worker thread,
        # so ten workers still space their requests that far apart.
        self._crawl_delay: dict[str, float] = {}
        self._next_at: dict[str, float] = {}
        self._pace_lock = threading.Lock()
        self._browser = None
        self._pw = None
        self._render_warned = False
        self._robots_lock = threading.Lock()
        self._render_lock = threading.Lock()

    # -- robots.txt -------------------------------------------------------
    def allowed(self, url: str) -> bool:
        if not self.respect_robots:
            return True
        parsed = urlparse(url)
        base = f"{parsed.scheme}://{parsed.netloc}"
        with self._robots_lock:
            rp = self._robots.get(base)
            if rp is None:
                rp = urllib.robotparser.RobotFileParser()
                # Fetch robots.txt with OUR browser User-Agent. urllib's own
                # reader uses a default Python UA that Cloudflare-style sites
                # often 403 -- and a 403 is interpreted as "disallow all",
                # falsely blocking sites whose robots.txt actually allows us.
                try:
                    resp = self.session.get(f"{base}/robots.txt", timeout=self.timeout)
                except Exception:
                    resp = None
                # A challenge on robots.txt is not "no robots.txt, so allow":
                # it is the site refusing automated clients outright.
                why = challenge_reason(resp) if resp is not None else None
                if why:
                    raise Blocked(f"{parsed.netloc} answers with a {why} — it blocks automated access")
                if resp is not None and resp.status_code == 200:
                    rp.parse(resp.text.splitlines())
                else:
                    rp.allow_all = True       # no usable robots.txt -> allow
                self._robots[base] = rp
                try:
                    delay = float(rp.crawl_delay(self.session.headers.get("User-Agent", "*")) or 0)
                except Exception:
                    delay = 0.0
                self._crawl_delay[base] = delay
                if delay > 0:
                    print(f"  [robots] {parsed.netloc} asks for {delay:g}s between requests — honouring it")
        ua = self.session.headers.get("User-Agent", "*")
        try:
            return rp.can_fetch(ua, url)
        except Exception:
            return True

    # -- fetching ---------------------------------------------------------
    def get(self, url: str) -> str | None:
        """Return page HTML, or None on failure / disallowed."""
        if not self.allowed(url):
            print(f"  [robots] disallowed: {url}")
            return None
        self._pace(url)
        html = self._render(url) if self.render else self._http(url)
        # Polite throttle with a little jitter (delay 0 = full speed).
        if self.delay > 0:
            time.sleep(self.delay + random.uniform(0, self.delay * 0.3))
        return html

    def _pace(self, url: str) -> None:
        """Wait out the host's robots.txt Crawl-delay, if it set one for us.
        Each request reserves the next slot under the lock, so parallel workers
        queue behind one another instead of all firing together."""
        p = urlparse(url)
        base = f"{p.scheme}://{p.netloc}"
        delay = self._crawl_delay.get(base, 0.0)
        if delay <= 0:
            return
        with self._pace_lock:
            now = time.monotonic()
            start = max(now, self._next_at.get(base, 0.0))
            self._next_at[base] = start + delay
        if start > now:
            time.sleep(start - now)

    def _http(self, url: str) -> str | None:
        for attempt in range(1, self.retries + 1):
            try:
                resp = self.session.get(url, timeout=self.timeout)
                # A challenge is an answer, not a glitch: never retried, and it
                # ends the run (see Blocked).
                why = challenge_reason(resp)
                if why:
                    raise Blocked(f"{urlparse(url).netloc} answers with a {why} — it blocks automated access")
                resp.raise_for_status()
                return decode_page(resp)
            except requests.RequestException as exc:
                if attempt == self.retries:
                    print(f"  [error] {url}: {exc}")
                    return None
                time.sleep(2 ** attempt)
        return None

    def _render(self, url: str) -> str | None:
        try:
            # Playwright's sync API isn't thread-safe; serialise browser use.
            with self._render_lock:
                page = self._browser_page()
                page.goto(url, timeout=self.timeout * 1000, wait_until="networkidle")
                content = page.content()
                page.close()
            return content
        except Exception as exc:
            # Most common cause: Playwright (or its browser) isn't installed.
            # Don't crash the run -- warn once and fall back to plain HTTP, which
            # works for the large majority of stores.
            if not self._render_warned:
                reason = "browser not installed" if "executable" in str(exc).lower() else "render failed"
                print(f"  [render] {reason}; using plain HTTP instead.")
                print("           To enable JavaScript rendering, run once:")
                print("               pip install playwright")
                print("               playwright install chromium")
                self._render_warned = True
            self.render = False  # stop trying for the remaining pages
            return self._http(url)

    def _browser_page(self):
        if self._browser is None:
            from playwright.sync_api import sync_playwright

            self._pw = sync_playwright().start()
            self._browser = self._pw.chromium.launch(headless=True)
        return self._browser.new_page()

    def close(self):
        if self._browser is not None:
            self._browser.close()
        if self._pw is not None:
            self._pw.stop()
        self.session.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
