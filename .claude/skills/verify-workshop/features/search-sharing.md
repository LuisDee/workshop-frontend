---
summary: Covers the head of `/` (canonical, share tags, Event data), `/og.png`, `/robots.txt` and the sitemap, all derived from the content file.
---

# Search and sharing

Source: `src/lib/seo.ts`, `src/pages/index.astro`, `src/pages/robots.txt.ts`, `src/seo/integration.ts`. Routes: `/`, `/og.png`, `/robots.txt`, `/sitemap-index.xml`, `/sitemap-0.xml`.

## Sub-features

- `seo-head` the head of `/` has `link[rel="canonical"]`, `meta[property="og:url"]`, `og:image`, `og:site_name` (the site name in `src/content/site.json`), `og:title` (the tab title: workshop title, a bar, the site name), `og:description`, `meta[name="twitter:card"]` and one `script[type="application/ld+json"]` holding an Event.
- `seo-title` the tab of `/` reads `Beginner Heels Workshop | Steph x Deja` and every other page puts its own title first, then ` | Steph x Deja`. The canonical, sitemap and robots use `https://stephxdeja.com`.
- `seo-event` the Event name, start, end, venue (name and address, with the country), hosts and offer price come from the content file. The Event uses the resolved build offer, with `priceCurrency` and with `validThrough` only for early. A full early allocation bakes standard even before the deadline. The browser leaves this data alone.
- `seo-og-image` `/og.png` is a 1200 by 630 PNG.
- `seo-robots` `/robots.txt` allows crawling and names `sitemap-index.xml` on the site url from `src/content/site.json`. The sitemap lists the production url only.

## How to get to it (user POV)

- A visitor pastes the page link into a chat or a post and sees the card: title, description, image.
- A search engine reads the canonical link, the Event data, `robots.txt` and the sitemap. Nothing a visitor sees on the page changes, except that the early bird line changes to “Early bird has sold out.” (or goes, when early has no limit) once its deadline has passed at the build clock.

## Driving it with curl and Node

Preconditions: a preview from `SKILL.md`, Launch, on `http://127.0.0.1:<port>`; `OFFLINE=true`.

- **Head.** `curl -s "$ORIGIN/" > page.html`, then read the canonical link and the `og:` and `twitter:card` tags. `og:url`, `og:image` and the canonical link are absolute and start with the `url` in `src/content/site.json`.
- **Event.** Parse the `application/ld+json` block with `JSON.parse`. `offers.price` and `priceCurrency` equal the content file's price for the build clock, and the name, `startDate` and venue equal the file.
- **Image.** `curl -s -o /dev/null -w '%{http_code} %{content_type}' "$ORIGIN/og.png"` answers `200 image/png` and the first eight bytes are the PNG signature (`89 50 4e 47 0d 0a 1a 0a`).
- **Robots and sitemap.** `curl -s "$ORIGIN/robots.txt"` and `curl -s "$ORIGIN/sitemap-0.xml"` name the production url only.
- **Browser.** Open `/` in a real browser. No console error or warning, and no `securitypolicyviolation` event (the inline JSON-LD must pass the page policy). `tests/unit/seo.test.ts`, `tests/unit/seo-build.test.ts` and `tests/unit/share-image.test.ts` check the same values from the build.

Evidence: 2026-12-13 (task 7.8), local build of `main` (`f9f5250`) on port 4388. Canonical `https://workshop.example/`, `og:image` `https://workshop.example/og.png`, `twitter:card` `summary_large_image`. JSON-LD `Event` `Beginner Heels Workshop`, start `2027-01-23T12:00:00-08:00`, offer `50.00` `USD` `PreOrder`, `validThrough` `2026-12-31T23:59:59-08:00`. `/og.png` `200 image/png` 48436 bytes, PNG signature present. `robots.txt` `Allow: /` and `Sitemap: https://workshop.example/sitemap-index.xml`. `sitemap-0.xml` 200. `npx vitest run tests/unit/seo.test.ts tests/unit/seo-build.test.ts tests/unit/share-image.test.ts` exit 0, 3 files, 41 tests. The browser console check was not run. Sandbox preview: `/` 200, `/og.png` 200 `image/png` 48448 bytes, `/robots.txt` 200 with the same two lines, `/sitemap-index.xml` 200.

## Gotchas

- An availability answer can change the visible price while the Event stays at the build offer. Meta descriptions still use the build clock and may be stale.
- In offline mode `sitemap-0.xml` lists `/offline/workshop-block/<state>/` pages and `/thanks/`, `/cancelled/` as well as `/faq/`, `/privacy/`, `/refund/` and `/terms/`. The hosts are all the site url from `src/content/site.json`, so the "production url only" check holds, but a production build should not list the offline pages. Check that when the live deploy exists.
- `/sitemap-index.xml` and `/sitemap-0.xml` are written by `src/seo/integration.ts` at build time. A dev server does not serve them.
