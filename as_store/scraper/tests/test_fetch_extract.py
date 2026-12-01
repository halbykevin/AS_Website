"""Regression tests for the scraper fixes made while adding 961souq.com.

    cd as_store/scraper && python -m unittest discover tests
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from ecom_scraper.fetch import challenge_reason, decode_page  # noqa: E402
from ecom_scraper.extract import _trim_trail, parse  # noqa: E402
from ecom_scraper.runner import _is_sitemap, _locs  # noqa: E402


class FakeResponse:
    def __init__(self, body: bytes, status=200, headers=None):
        self.content = body
        self.status_code = status
        self.headers = {k.lower(): v for k, v in (headers or {}).items()}
        self.headers = _CI(self.headers)

    @property
    def text(self):
        # What requests does for text/html without a charset: ISO-8859-1.
        return self.content.decode("iso-8859-1")


class _CI(dict):
    def get(self, key, default=None):
        return super().get(key.lower(), default)


class DecodePage(unittest.TestCase):
    def test_html_without_a_charset_header_is_read_as_utf8(self):
        # 961souq: "Content-Type: text/html", UTF-8 bytes. requests alone gives
        # "DisplayPortâ\x84¢".
        r = FakeResponse("Mini DisplayPort™ to DVI".encode("utf-8"), headers={"Content-Type": "text/html"})
        self.assertEqual(decode_page(r), "Mini DisplayPort™ to DVI")

    def test_the_pages_own_meta_charset_wins(self):
        body = '<meta charset="windows-1252"><p>caf\xe9</p>'.encode("windows-1252")
        r = FakeResponse(body, headers={"Content-Type": "text/html"})
        self.assertIn("café", decode_page(r))

    def test_a_declared_charset_is_trusted(self):
        r = FakeResponse("x".encode("utf-8"), headers={"Content-Type": "text/html; charset=utf-8"})
        self.assertEqual(decode_page(r), r.text)


class Challenges(unittest.TestCase):
    def test_cloudflare_header(self):
        r = FakeResponse(b"<html></html>", 403, {"cf-mitigated": "challenge"})
        self.assertIn("Cloudflare", challenge_reason(r))

    def test_challenge_page_without_the_header(self):
        r = FakeResponse(b"<title>Just a moment...</title>", 503)
        self.assertIsNotNone(challenge_reason(r))

    def test_an_ordinary_page_is_not_a_challenge(self):
        # Cloudflare injects its challenge-platform script into normal pages too.
        r = FakeResponse(b"<script src='/cdn-cgi/challenge-platform/scripts/jsd/main.js'></script>", 200)
        self.assertIsNone(challenge_reason(r))

    def test_a_plain_404_is_not_a_challenge(self):
        self.assertIsNone(challenge_reason(FakeResponse(b"Not found", 404)))


class Breadcrumbs(unittest.TestCase):
    def test_the_product_under_a_longer_seo_title_is_not_a_category(self):
        trail = ["Home", "HP USB-C to Multi-Port Hub - Compact Connectivity Solution with HDMI and USB Ports"]
        self.assertEqual(_trim_trail(trail, "HP USB-C to Multi-Port Hub", "https://961souq.com/products/x"), [])

    def test_real_categories_survive(self):
        trail = ["Home", "Computers & Gear", "Laptops", "HP Victus 15"]
        self.assertEqual(_trim_trail(trail, "HP Victus 15", "https://pacmax.me/p"), ["Computers & Gear", "Laptops"])

    def test_a_jsonld_crumb_linking_to_the_page_itself_is_dropped(self):
        html = """<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[
          {"position":1,"name":"Home","item":"https://shop.test/"},
          {"position":2,"name":"Cables","item":"https://shop.test/collections/cables"},
          {"position":3,"name":"USB-C Cable 2m Braided Fast Charge","item":"https://shop.test/products/usb-c"}]}</script>
          <script type="application/ld+json">{"@type":"Product","name":"USB-C Cable","offers":{"price":"5"}}</script>"""
        p = parse(html, "https://shop.test/products/usb-c")
        self.assertEqual(p.category_path, ["Cables"])


class Descriptions(unittest.TestCase):
    # pacmax.me's Google Fitbit Air page, as served (2026-12-01): an AI chat's
    # stylesheet pasted into WordPress as a visible paragraph.
    PASTED_CSS = (
        "<p>&#8216;<br />\na {<br />    text-decoration: none;<br />    color: #464feb;<br />}<br />"
        "tr th, tr td {<br />    border: 1px solid #e6e6e6;<br />}<br />tr th {<br />"
        "    background-color: #f5f5f5;<br />}</p>"
    )

    def _desc(self, body):
        html = f'<div id="tab-description">{body}</div>'
        return parse(html, "https://pacmax.me/?product=x").description

    def test_a_pasted_stylesheet_paragraph_is_dropped(self):
        d = self._desc(self.PASTED_CSS + "<h2>Fitbit Air</h2><p>A screenless tracker.</p>")
        self.assertEqual(d, "## Fitbit Air\n\nA screenless tracker.")

    def test_style_and_script_tags_never_become_copy(self):
        d = self._desc("<p><style>a{color:red}</style>Light.<script>var x = 1;</script></p>")
        self.assertEqual(d, "Light.")

    def test_prose_with_braces_survives(self):
        for text in (
            "Supports {Wi-Fi 6, Bluetooth 5.3} out of the box.",
            "Use mode {color: red} to set the LED; see the manual for details.",
            "Ships with: charger {USB-C}.",
        ):
            self.assertEqual(self._desc(f"<p>{text}</p>"), text)


class Sitemaps(unittest.TestCase):
    def test_locs_are_unescaped(self):
        xml = "<loc>https://961souq.com/sitemap.xml?section=products&#38;page=2</loc><loc>https://a.test/?a=1&amp;b=2</loc>"
        self.assertEqual(_locs(xml), ["https://961souq.com/sitemap.xml?section=products&page=2", "https://a.test/?a=1&b=2"])

    def test_a_shopify_child_sitemap_is_a_sitemap(self):
        self.assertTrue(_is_sitemap("https://961souq.com/sitemap.xml?section=products&page=2"))
        self.assertTrue(_is_sitemap("https://pacmax.me/product-sitemap.xml"))
        self.assertFalse(_is_sitemap("https://961souq.com/products/x"))


if __name__ == "__main__":
    unittest.main()
