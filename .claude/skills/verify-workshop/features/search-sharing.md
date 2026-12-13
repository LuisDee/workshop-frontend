---
summary: Covers the head of `/` (canonical, share tags, Event data), `/og.png`, `/robots.txt` and the sitemap, all derived from the content file.
---

# Feature: search and sharing

Source: `src/lib/seo.ts`, `src/pages/index.astro`, `src/pages/robots.txt.ts`, `src/seo/integration.ts`. Routes: `/`, `/og.png`, `/robots.txt`, `/sitemap-index.xml`, `/sitemap-0.xml`.

## What it shows

- The head of `/` has a canonical link, Open Graph and Twitter card tags, and one `script[type="application/ld+json"]` holding an Event.
- The Event name, start, end, venue, hosts and offer price come from the content file. The offer price is the price a buyer pays at the build clock (`SOURCE_DATE_EPOCH` when set).
- `/og.png` is a 1200 by 630 PNG.
- `/robots.txt` allows crawling and names `sitemap-index.xml` on the site url from `src/content/site.json`.

## Selectors

- `link[rel="canonical"]`
- `meta[property="og:url"]`, `meta[property="og:image"]`, `meta[name="twitter:card"]`
- `script[type="application/ld+json"]`

## Check

- Open `/` in a real browser. No console error or warning, and no `securitypolicyviolation` event (the inline JSON-LD must pass the page policy).
- Parse the JSON-LD with `JSON.parse`. Its `offers.price` and `priceCurrency` equal the content file's price for the build clock.
- `og:url`, `og:image` and the canonical link are absolute and start with the `url` in `src/content/site.json`.
- Fetch `og:image` path from the preview server. It answers `image/png` and the PNG signature is present.
- Fetch `/robots.txt` and `/sitemap-0.xml`. Both name the production url only.
- No screenshot is needed. Nothing a visitor sees changes, except that the early bird line is gone once its deadline has passed at the build clock.
- Save the parsed values as `evidence/search-sharing.json`.
