---
summary: Covers the buy link, the places line and the sold out follow line on `/` in an offline build, and every state of the journey from the link to thanks.
---

# Buy flow, offline

The buy link and the places line on `/` in an offline build, and every state of the journey from the link to the thanks page. Sources: `src/pages/index.astro`, `src/availability/client.ts`, `src/lib/availability-line.ts`, `src/payments/fake-checkout/routes/availability.ts`.

## Sub-features

- `buy-link` `[data-testid=buy-link]` is a server-rendered `<a href>` to `/offline/checkout/<slug>?tier=early` (`?tier=standard` for a page built after the deadline). The hero and ticket anchors change together on the latest server tier, sellout, closure or deadline. Both remain plain links throughout.
- `standard-fallback` while early leads, check that `buy a standard ticket for $65` is visible without script and after a failed or unknown read when a verified standard address exists. A known answer hides it. Check it stays hidden after 30 seconds and when showing standard.
- `terms-note` `[data-testid=terms-note]` (hero) and `[data-testid=terms-note-ticket]` (ticket section) are in the server HTML under each buy control. They read `Buying means you agree to the terms.`, with `terms` a link to `/terms/` built from `POLICY_LINKS`. The Stripe link asks for the terms tick box (`waiverRequired` is `true`), so pressing pay without ticking is refused on the hosted checkout. The offline checkout has no tick box. `tests/e2e/buy-flow.spec.ts` checks the notes with JavaScript off.
- `places-line` `[data-testid=availability]` is in the server HTML with `hidden` and `data-state=limited`. A script reads `/offline/availability/<slug>` and shows it only when the workshop is sold out. The page never prints a count and never says “limited places”.
- `places-count` a fresh known read with places left keeps the line hidden with `data-state=left`. The count is not shown anywhere.
- `places-sold-out` `Sold out` only from a fresh known read whose `soldOut` is true, or a fresh `{kind:'closed'}` read (a link closed by hand). After the last payment the endpoint answers known with `soldOut` true, so reloading `/` reads `Sold out`.
- `sold-out-follow` `[data-testid=sold-out-follow]` is in the server HTML with `hidden`. The script shows it while the line reads `Sold out` and hides it again when the line leaves that state. It reads `Follow Steph and Deja on Instagram for the next workshop.`, with one link per host from `site.json`, built like the Contact links. It sits in the hero under the sale note. The Contact section keeps its own links.
- `places-limited` failed, unknown, garbage, stale reads or reads over five seconds ahead, and JavaScript off, keep the line hidden with `data-state=limited`. Never `Sold out`.
- `checkout-fields` On Stripe's hosted checkout (sandbox only, not offline) a buyer must type an email and a full name, and may type an Instagram handle. Paying with the name empty leaves the buyer on the checkout. The payment gets a Customer and the label `workshop=<lookup key>`. Driven once 2026-12-19 for task 6.16 against the sandbox links, evidence in `docs/evidence/6.16/`.

## How to get to it (user POV)

- A visitor opens `/`, reads the line, presses `Buy a ticket` and lands on the fake checkout. After paying they land on the thanks address.

## Driving it with Playwright

Preconditions:

- A preview is running from `SKILL.md`, Launch, built with `OFFLINE=true`.

- **Spec.** Run `npx playwright test tests/e2e/buy-flow.spec.ts tests/e2e/early-bird-cap.spec.ts --workers=2`. It runs on `offline-desktop` and `phone-iphone-17` only. Exit 0.
- **Journey.** From `/` press the buy link and pay, decline, back out and expire. Reset with `earlyPlaces` set to the capacity, because the early link refuses more than its own limit. Then sell `capacity - 1`: the line stays hidden with `data-state=left`. Pay the last place and reload `/`: the line reads `Sold out`, and the link still reaches the sold out screen. Two buyers at the last place: one reaches thanks, the other sees the sold out screen. With JavaScript off, or the availability address answering 500, aborting, answering garbage or never answering, the link reaches checkout and the line stays hidden.

Evidence: `evidence/6.7/drive.json` and four small screenshots. The sold out follow line ran once on 2026-12-13 in desktop Chromium and iPhone 17 WebKit against a preview with a fresh `closed` answer: line `Sold out`, two host links, no overflow, no `Limited places` in `main`. The script output is in `evidence/8.7-code/drive.json`, which git ignores.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run test:e2e -- tests/e2e/buy-flow.spec.ts --project=offline-desktop --workers=2` exit 0, 35 passed, and the same on `phone-iphone-17`, exit 0, 35 passed. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- `evidence/6.7/drive.json` has `ok:false` for one check only: the iPhone 17 console check. WebKit logs a `style-src` refusal on every page, `/` included (see `status-pages.md`), and again on the checkout page under its own policy. Desktop has no console error. Every other step passed on both engines, including `Sold out` after the last place.
- After the last place sells the endpoint answers known with `soldOut` true (it also finds a full inactive link), and the page says `Sold out`. The endpoint caches for 30 seconds, so a reload within that window can still show the previous offer.
- Never Read a full-size screenshot. Ask a subagent to describe a copy scaled to 1000 px.
