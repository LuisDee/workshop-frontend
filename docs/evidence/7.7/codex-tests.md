# 7.7 test-suite review: Codex seat (read-only, high effort)

Pass 1 ran as `codex exec --sandbox read-only -c model_reasoning_effort="high"` over `tests/` and `scripts/check-the-*`. It reported four findings and none in `scripts/check-the-*`, so it did not cover that half of the brief. Pass 2 (deeper, scoped to the check scripts, their seeded faults and the buy-path tests) was cancelled when the owner parked 7.7. No Stripe key reached the reviewer. Raw output follows, then what happened to each finding.

## Findings

1. **[tests/e2e/buy-flow.spec.ts:294](</Users/luisdeburnay/dev/workshop-wt/Samba/tests/e2e/buy-flow.spec.ts:294>) — kind 3 — high.** The server-rendered-link check requires the offline checkout path, and the buy journeys use the offline checkout; if the online page points to a stale or incorrect Stripe Payment Link, these tests still pass. I found no browser journey in the reviewed tests that follows the rendered link through a real Stripe sandbox checkout; the sandbox contract tests exercise the gateway separately.

2. **[tests/unit/stripe-sync.test.ts:33](</Users/luisdeburnay/dev/workshop-wt/Samba/tests/unit/stripe-sync.test.ts:33>) — kind 1 — medium.** The sync tests inspect `FakeStripe`’s private maps and write-call counts; if those internals reflect the expected price and link while the Stripe-visible result differs, these assertions pass. The sandbox contract tests check the gateway separately, but do not run the content-derived sync through it.

3. **[tests/unit/facts-live-once.test.ts:49](</Users/luisdeburnay/dev/workshop-wt/Samba/tests/unit/facts-live-once.test.ts:49>) — kind 1 — low.** This check reads source files and searches for literal fact strings; if a page renders an incorrect title or price assembled from pieces that do not match those strings, the check passes. The rendered-page fact checks in other tests reduce this risk, but this test itself verifies source text rather than visitor output.

4. **[tests/unit/stripe-fake.test.ts:90](</Users/luisdeburnay/dev/workshop-wt/Samba/tests/unit/stripe-fake.test.ts:90>) — kind 2 — low.** After reusing an inactive promotion code, `.toBeDefined()` accepts any resolved value; a fake implementation returning an empty object or an unrelated ID still passes. Line 101 uses the same weak assertion for a valid expiry.

## Not a problem

- [tests/e2e/buy-flow.spec.ts:279](</Users/luisdeburnay/dev/workshop-wt/Samba/tests/e2e/buy-flow.spec.ts:279>) checks JavaScript-off navigation, failed or stalled availability requests, and a slow network.
- [tests/e2e/buy-flow.spec.ts:385](</Users/luisdeburnay/dev/workshop-wt/Samba/tests/e2e/buy-flow.spec.ts:385>) covers availability freshness and sold-out presentation.
- [tests/e2e/offline-checkout.spec.ts:124](</Users/luisdeburnay/dev/workshop-wt/Samba/tests/e2e/offline-checkout.spec.ts:124>) checks that a sold-out checkout refuses the next buyer.
- [tests/unit/build-guard.test.ts:41](</Users/luisdeburnay/dev/workshop-wt/Samba/tests/unit/build-guard.test.ts:41>) exercises key-mode and account-guard failures with fake keys.
- [tests/e2e/placeholder.spec.ts:80](</Users/luisdeburnay/dev/workshop-wt/Samba/tests/e2e/placeholder.spec.ts:80>) compares rendered workshop facts against the content file.
## What happened to each finding

1. Buy-flow tests never follow the real Stripe link (high). Not taken here. AGENTS.md already says the real link lands with task 6.1. Sent on to the Overseer note.
2. `stripe-sync.test.ts` reads `FakeStripe` private maps (medium). Not taken. The fake is the stand-in for the objects Stripe holds, and `npm run stripe:verify` is the check against the real sandbox. No change to a visitor-visible result.
3. `facts-live-once.test.ts` searches source text (low). Not taken. AGENTS.md rule 2 lists this gap, and `seo-build.test.ts` and `placeholder.spec.ts:80` compare rendered output with the content file.
4. `stripe-fake.test.ts` used `.toBeDefined()` on a resolved promotion code (low). Fixed in `afadcf8`. The tests now list the active codes and compare id, code, coupon and expiry. Seeded fault `scripts/faults/checks/stripe-fake-promotion-code-is-never-stored.mjs` makes the fake return an id and store nothing. `node scripts/check-the-checks.mjs "stripe fake returns a promotion"` printed PASS (the tests fail under the fault). The old assertions still passed under that fault in "cannot outlive its coupon".
