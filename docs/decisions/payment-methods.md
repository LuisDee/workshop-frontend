# Payment methods a buyer can see (task 6.14)

Read on 2026-12-13 from sandbox account `acct_1UlmcvDGJ9tJxXeB` with the restricted key, read only. No object was changed to produce this page.

## What the account allows

The account has one payment method configuration, `pmc_1UlmdSDGJ9tJxXeBk1vBvCom` ("Default"). A Payment Link with no `payment_method_types` uses it. The workshop link has `payment_method_types` unset, so the configuration decides.

| State | Methods |
|---|---|
| On | card, Apple Pay, Link, Cash App Pay, WeChat Pay, Samsung Pay, and the region-gated Bancontact, BLIK, EPS, Kakao Pay, MB WAY, Naver Pay, PAYCO, Pix, PromptPay |
| Off | Klarna, Affirm, Afterpay (Clearpay), Google Pay, iDEAL, Sofort, Przelewy24, SEPA debit, ACH (`us_bank_account`), Pay by Bank, Alipay, Amazon Pay, crypto, and the rest |

The key cannot read `payment_method_domains` (403), so whether the domain is registered for wallets is unknown.

## What a buyer is shown for USD 65

Measured on the real hosted page in headless Chromium, 2026-12-13.

| Buyer | Shown |
|---|---|
| Country GB, GBP (Adaptive Pricing picks this from the network address) | Card, plus express buttons for Apple Pay and Link |
| Country DE, NL, PL, BR, KR, TH, GBP | Card only |
| Country US, USD selected | Card, WeChat Pay, Cash App Pay, Link instant bank debit, plus the express buttons |

So the methods that exist for this price are card, Apple Pay, Link, Cash App Pay, WeChat Pay and Link instant bank debit. The region-gated methods are on in the configuration, and none of them appeared for a USD 65 price in the countries tried. Klarna, Affirm and Afterpay are off, so no buyer sees them.

## What follows for the matrix

- Cash App Pay is driven on Stripe's test pages, with one authorise row and one fail row. WeChat Pay has one row that passes when it is not offered. Link bank debit is CANNOT because Link sign-in rejects the sandbox test emails.
- Apple Pay and Samsung Pay need a real device wallet. Google Pay is off. These are CANNOT, and the owner's phone checklist covers Apple Pay.
- Klarna, Affirm and Afterpay are CANNOT because the account does not offer them. Turning them on is the owner's decision in the Dashboard. If the owner turns one on, rerun `npm run buy:matrix`.
- The displayed currency depends on the buyer's network address. A buyer in the United Kingdom sees GBP and Card only. Every session was still USD 65.00 (`amount_total` 6500), as in `sandbox-buy.md`.

## What the owner chose (2026-12-13)

The buy page offers cards (Apple Pay and Google Pay come with cards) and Cash App Pay. No pay-later method and no WeChat Pay. The workshop file holds the list as `paymentMethods`, and `stripe:sync` writes it to `payment_method_types` on the link. Stripe allows that update on an existing link, so no new link is needed.

Link stays for now. `payment_method_types` does not remove it, because it is an account setting. When the owner turns it off in the Dashboard, the express button and the bank option disappear and the matrix row `link-offered` flips to FAIL until its expectation changes.

## Link off (2026-12-21)

Owner, 2026-12-20: "can you use that to customise the checkout and remove link?"

Owner, 2026-12-21, asked whether to switch off Stripe's Link quick-pay button: "yes".

Link is an account setting on the default payment method configuration, not a field of a payment link. AGENTS.md rule 3 gives Stripe objects to the sync script, so the sync script owns this setting as a fixed rule (`LINK_AT_CHECKOUT` in `src/stripe/desired.ts`). It is not a workshop-file field: it is not a workshop fact and no page reads it.

- `npm run stripe:verify` reports drift when the default configuration shows Link on. `npm run stripe:sync -- --apply` sends one update that sets only `link.display_preference.preference` to `off`, and fails the run, naming the method, if the response shows another method changed (the update has then already happened, so it is reported, not prevented). A second run finds Link off and writes nothing.
- The key needs Payment Method Configurations Read and Write (`payment_method_configurations_read`, `payment_method_configurations_write`). Without them both commands say Link was not checked, never that it is off, and carry on with the workshops.

This supersedes the "Link stays for now" paragraph above and the owner's earlier plan to switch Link off in the Dashboard. Once the sync has run, the matrix row `link-offered` (`scripts/buy-matrix.mjs`) should expect Link not to be shown. Its expectation is not changed here.

## Link off, live account (2026-12-21)

Decision for the live job: it does not touch Link. Sandbox behaviour above stays as merged.

I read Stripe's current reference on 2026-12-21 (API version `2026-12-16.endive`):

- Create a payment link, https://docs.stripe.com/api/payment-link/create. It has `payment_method_types` and `payment_method_options` (card brand restrictions only). It has no `payment_method_configuration` parameter and no Link or wallet display field.
- Update a payment link, https://docs.stripe.com/api/payment-link/update. Same: `payment_method_types` is updatable, and an empty string returns the link to the dashboard settings. Nothing ties a link to a configuration.
- Payment Method Configurations, https://docs.stripe.com/api/payment_method_configurations. A configuration decides what is shown "when you don't explicitly specify payment method types". Nothing in it attaches to a Payment Link.
- Link with Checkout, https://docs.stripe.com/payments/link/checkout-link. "Restricting payment method types doesn't disable Link on its own", and a session that accepts cards can still offer Link. The per-session control is `wallet_options.link.display=never` on a Checkout Session, which a Payment Link does not expose. Account-wide, Link is disabled in the Dashboard payment method settings.
- Turn off Link, https://support.stripe.com/questions/how-to-turn-off-link. Only the Dashboard payment method settings.

So a link cannot exclude Link, and the only lever is the organiser's default configuration, which changes every checkout she runs. Under `--live` the sync neither reads nor writes any payment method configuration. It prints `link: left to the organiser (Dashboard > Settings > Payment methods)`, and verify shows that line as information, not drift. The restricted live key needs no Payment method configurations permission. The owner of the account turns Link off herself if she wants it off.
This supersedes the "Link stays for now" paragraph above and the owner's earlier plan to switch Link off in the Dashboard. Once the sync has run, the matrix row `link-offered` (`scripts/buy-matrix.mjs`) should expect Link not to be shown. On 2026-12-21 task 6.29b renamed it `link-not-offered` and changed it to expect Link absent.
