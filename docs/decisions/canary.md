# Canary

**Decision.** An hourly GitHub Actions run (`.github/workflows/canary.yml`, `npm run canary`) checks the live site and goes loud when it breaks. The address comes from the Actions variable `CANARY_URL`; with it empty the run fails with an error naming the variable, so a missing setup is red and not silent. The owner must set that variable. Schedules run only on the default branch, so the first run is after merge.

**What it checks** (`src/canary/canary.ts`, expectations derived from the content file, never typed):

- The page answers 200 and has a `data-testid="buy-link"` anchor whose address is a `https://buy|book|donate.stripe.com/` link. Today the link in a non-offline build is `#motion-sample` (task 6.1), so the canary is red until 6.1 lands. That is correct.
- A real Chromium opens the buy link. The checkout must show the workshop title and the expected price, and must not show the inactive message from `src/stripe/desired.ts`. A nonexistent link answers 403.
- `GET /api/availability/<slug>` answers 200 with kind `known`. `unknown` fails: it means the server cannot read Stripe.
- `GET /thanks/` answers 200 and contains the title.

Every check runs even if an earlier one failed, except the checkout, which needs the link. Each fetch has a 10 s limit and the checkout 30 s, so a hung page fails and does not hang.

**What it cannot do.** There is no Stripe key in it. Raw HTML of a Stripe link is a 671 KB script shell with status 200, so curl cannot judge it; the link's active state is read from the rendered page text. Before the early-bird cut-off the checkout may show the early or the standard price (the early discount is a coupon on the standard link); after it only the standard price passes. A second early link is not checked until task 6.15. Drift between Stripe and the content file, and key-based reads of the real link state, are not in it. Whether to give the canary the sandbox restricted key as an Actions secret is an ask still pending with the Overseer.

**How the owner hears of it.** No paid service. A red run opens an issue labelled `canary` (or comments on the open one) with the failure lines and the run URL, and the run itself fails, so GitHub emails the owner about the failed run. A green run closes the open canary issue.

**Cost.** One run a hour is 720 runs a month. Measured locally against a stub site: a green run takes 9.0 s (8 s of that is the wait for the checkout page to render), a failed-page run 0.5 s. Each job bills at least 1 minute; with the Chromium install the estimate is about 2 minutes, so about 1,440 minutes a month. That minute figure is unmeasured on a runner until the first scheduled run. It is free while the repo is public; if the repo goes private it counts against the plan's minutes. GitHub disables scheduled workflows in a public repo after 60 days without repository activity.
