# Early-bird price design

**Recommendation.** Use candidate A: one Payment Link at 65.00 USD, one coupon of 15.00 USD off, one promotion code,
and a buy link that carries `prefilled_promo_code`. One link keeps one payment limit, which both prices share, with no
server of ours in the money path. That limit is "at most N" until task 6.9 settles the race. Stripe enforces the deadline. The page only chooses which price to show.
The buy link stays a plain `<a href>`. Docs read on 2026-12-12. Nothing was created in any Stripe account.
**Confirmed** means a page says it. **Unconfirmed** names the sandbox experiment that settles it.

## 1. Candidate A: coupon, promotion code, prefilled link

- **Confirmed.** `prefilled_promo_code` enters a promotion code on the payment page by URL, for example
  `...?prefilled_promo_code=20off`. It has no effect unless promotion codes are enabled on the link. It takes
  alphanumeric characters only, is case insensitive, and an invalid value is disregarded while the page works.
  https://docs.stripe.com/payment-links/customize
- **Confirmed.** Enable it with `allow_promotion_codes=true` on the link. https://docs.stripe.com/payment-links/promotions
- **Confirmed.** The buyer can still edit the field, so the code paid with may differ from the prefilled one. The
  buyer can change or clear it. https://docs.stripe.com/payment-links/customize
- **Confirmed.** A Payment Link has no `discounts` parameter, so the coupon cannot be attached to the link. The code
  applies only when the buyer's checkout page holds it. https://docs.stripe.com/api/payment-link/create
- **Confirmed.** `redeem_by` is "the last time at which the coupon can be redeemed". After it, the coupon "can no
  longer be applied to new customers". It is a Unix timestamp, at most 5 years ahead.
  https://docs.stripe.com/api/coupons/create
- **Confirmed.** A promotion code takes `expires_at`, no later than the coupon's `redeem_by`, which fills it if unset.
  An expired code stays inactive. https://docs.stripe.com/payments/checkout/discounts
- **Confirmed.** Payment Links make guest customers, so leave `first_time_transaction` off.
  https://docs.stripe.com/payment-links/promotions
- **Unconfirmed.** What the buyer sees: whether the prefilled field shows the code, the 15.00 line and a 50.00 total
  before payment. Experiment: sandbox link plus code, open the URL, screenshot, repeat with `redeem_by` in the past.
- **Unconfirmed.** What an expired prefilled code shows, and whether the buyer can still pay 65.00. Same experiment.
- **Unconfirmed.** Whether `redeem_by` is checked when the buyer pays or only when the page loads. The docs say
  "applied", not when. Experiment: coupon with `redeem_by` 3 minutes ahead, load the page, wait, pay, read the
  session's `amount_total`. Also settles the open-session case and whether the boundary second is inclusive.

## 2. Candidate B: two prices, two links

- **Confirmed.** The payment limit is set per link. https://docs.stripe.com/payment-links/customize
  Each link counts its own completed sessions, so two links give two counts.
- **Inferred.** Each link would need `limit = capacity` at the start, so the two together could sell twice the
  capacity. To hold the cap, something must lower the late link's limit by the early sales and deactivate the
  early link at the deadline. A Payment Link has no expiry parameter, only `active`.
  https://docs.stripe.com/api/payment-link/update Both jobs need a clock and a writer that runs after the build.
  That is a server of ours holding a write key, which the PLAN architecture rules out. The handover also races.

## 3. Candidate C: scheduled or tiered pricing on Payment Links

- **Confirmed.** The create and update pages list no schedule, expiry or discount parameter for a link.
  https://docs.stripe.com/api/payment-link/create Coupons and `redeem_by` are the only date control found. A
  price-level validity date is **unconfirmed**. Experiment: none needed unless A fails in section 1.

## 4. What enforces what at the deadline

| Part | Stripe by itself | The page |
|---|---|---|
| New buyers after the deadline | Coupon is invalid, code inactive (confirmed, section 1) | Show 65.00 |
| The cap | One link, one limit, any price (confirmed, `docs/decisions/stripe.md` 1) | Unchanged |
| Buyer with an open session | Unconfirmed, see section 1 | Say the checkout shows the final price |

- **Time zone.** The deadline is one instant. The content file holds it with a zone name, like `start`, and the sync
  script turns it into Unix seconds for `redeem_by` and `expires_at`. The page formats it in the venue zone with the
  zone shown. "Until 1 January 2027" is ambiguous. This file assumes the last early minute is 31 December 23:59 in the
  venue zone, so `redeem_by` is 23:59:59 that day. The owner confirms the zone and the end.
- **Which price to show.** `priceAt(workshop, now)` is a pure function of the file and `now` (task 6.1). The no-JS
  HTML states both prices and the deadline in a sentence that stays true after it. A script marks the live price. A
  scheduled build at the deadline refreshes the static page. The checkout never depends on either.
- **Around the deadline.** A device clock can differ from Stripe's. In the last hour show the exact deadline and zone.
  The checkout page is the price of record. Never claim a price it does not show.
- **Getting the early price late.** A buyer who types the code after the deadline is refused by Stripe (section 1,
  unconfirmed for the exact message). A buyer with a session open may still pay 50.00 after the deadline if Stripe
  checks only at page load. That costs 15.00 per such buyer. Accept it. A changed device clock does nothing.

## 5. Restricted keys

- **Inferred** from https://docs.stripe.com/keys/restricted-api-keys: the sync script gains Write on Coupons and
  Promotion Codes, the drift check gains Read on both. The availability endpoint and the 6.8 key gain nothing.
- **Unconfirmed.** The Dashboard labels, and whether one resource covers both. Task 6.3 records each 403 in the sandbox.

## Changes to PLAN.md

1. **2.4.** Replace "optional early-bird price with its deadline" by "optional early-bird price in minor units and a
   deadline with zone name, the last early instant". Done when: a table of invalid files is rejected, including a
   deadline in the past, a deadline without zone, and an early price not below the price.
2. **6.1.** Add `priceAt(workshop, now)` returning the tier, the amount and the deadline instant. Done when: property
   tests cover every time zone, the second before and after the deadline, and a missing early-bird price.
3. **6.3.** Also creates the coupon (`amount_off` from price minus early price, `currency`, `redeem_by`) and the
   promotion code (`expires_at`, no first-time restriction), sets `allow_promotion_codes=true`, and prints the buy
   link with `prefilled_promo_code`. Idempotent by the code. Add Coupons and Promotion Codes Write to its keys.
4. **6.4.** Also compares `allow_promotion_codes`, the coupon amount, currency and `redeem_by`, and the promotion
   code, its `active` state and `expires_at`, against the file and `now`. Add Coupons and Promotion Codes Read.
5. **New task 6.11.** Sandbox experiment for the three unconfirmed items in section 1. Needs: 6.3. Done when: each
   result is recorded in this file with a screenshot under `evidence/`.
