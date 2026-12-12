# Decision: private-lesson booking tool (task 1.3)

**Recommendation: keep Cal.com.** It is the only tool checked where a solo user takes Stripe-paid bookings on the free plan, and its API lists event type length and price without a paid tier. Calendly needs a paid seat for Stripe. Acuity has no free plan. Square Appointments does not use Stripe.
**What would change it.** Switch to Calendly Standard if task 6.10 cannot connect Stripe in test mode on Cal.com, or if Cal.com shows a per-booking fee. Switch to Square only if the teacher already uses Square.

Facts were read on 2026-12-12 from the URLs shown. `unconfirmed` means the vendor docs did not state it.

## 1. Comparison

| | Cal.com | Calendly | Square Appointments | Acuity |
|---|---|---|---|---|
| Free plan | 1 user, unlimited links and bookings [1] | 1 event type, 1 calendar [5] | Free, $0 per location, unlimited staff calendars [9] | None, 7-day trial [13] |
| Paid booking on free plan | Yes, Stripe and PayPal [1] | No. Stripe is on Standard, $10 per seat per month, billing term `unconfirmed` [5] | Prepayment listed, tier `unconfirmed` [9] | Not applicable. Starter is $16 per month billed yearly [13] |
| Merchant of record | `unconfirmed`. Terms call payment providers third-party services [4] | `unconfirmed` [5] | `unconfirmed` | `unconfirmed` |
| Fee on top of the payment processor | None stated on pricing or terms [1][4]. Stripe's minimum charge applies [2] | `unconfirmed` | Square only. Online 3.3% + 30 cents on Free [9] | `unconfirmed` |
| Embed | Inline, popup, floating button script [3]. Docs page for the snippet `unconfirmed` | Inline, popup widget, popup text [6] | Booking widget and Book Now button [9] | HTML embed code from the account [14] |
| Reads length and price by API | Yes, `lengthInMinutes`, `price`, `currency` [7] | Duration only. `is_paid` flag, no price field [8] | Through the Catalog, no price example found [10] | No services endpoint found. API is Premium only [13][15] |

Stripe has no booking product in its docs index [11]. The Stripe app marketplace did not load, so Stripe apps are `unconfirmed` [12].

## 2. Cal.com details

**Embed and fallback.**
- The embed script is `https://app.cal.com/embed/embed.js` and it defines inline, modal and floating button elements [3]. The docs index lists no embed page [16], so copy the snippet from the Cal.com dashboard in task 6.10 and record it.
- The no-JavaScript fallback is a plain link to the event page, `https://cal.com/<username>/<slug>`. The link format is `unconfirmed` in the docs. Task 6.10 checks it against the real link.
- Content security policy domains for the embed are `unconfirmed`. The script calls `https://api.cal.com/v2` [3]. Task 2.12 must test the real embed with the policy on.

**Reading length and price in a test.**
- `GET https://api.cal.com/v2/event-types` with header `cal-api-version: 2026-06-12` returns `lengthInMinutes`, `price` and `currency` [7].
- The `Authorization` header is optional in the schema, and other callers see public event types [7]. Whether a key is needed for a given username is `unconfirmed`. Use a read-only key kept in the environment, never committed.
- The unauthenticated rate limit is 120 requests per minute [17].
- The contract check compares these values with the site's content file (task 2.4).

**Stripe in a sandbox.**
- Enable it per event type under Payments and Seats, then Paid booking, then Stripe, then Collect payment on booking [2].
- The connect link comes from `GET /v2/stripe/connect`, which returns `authUrl`, and `GET /v2/stripe/save` takes `state` and `code` [18]. That points to an OAuth flow.
- Test mode support is `unconfirmed`. Task 6.10 must connect a Stripe sandbox account and record one booking. If Cal.com only accepts live accounts, the recommendation changes.

**What an automated test may drive.**
- Allowed. Calls to the documented API within rate limits [4][17].
- Not allowed. Scraping or crawling Cal.com other than through the documented API [4, section 4.3].
- So the contract check calls the API. Browser tests drive only our own page and a local stub, and they never book on the real page. The one real sandbox booking in task 6.10 is made by hand.

## 3. One Stripe account for both

- Not answered by the Cal.com docs. `unconfirmed` [18].
- Stripe Payment Links and an app connected by OAuth are separate objects on one account, so sharing is expected. Treat that as `unconfirmed` until task 6.10 does it in a sandbox.
- Rule 3 of `AGENTS.md` still holds. The sync script creates the workshop Payment Link. Cal.com creates its own charges, and the sync script never touches them.
- Cal.com charges land in the connected account's balance. Reports must separate lesson charges from workshop charges by product. `unconfirmed`, check in 6.10.

## Sources

1. https://cal.com/pricing
2. https://cal.com/docs/features/event-type-pricing-and-add-ons.md
3. https://app.cal.com/embed/embed.js
4. https://cal.com/terms
5. https://calendly.com/pricing
6. https://developer.calendly.com/api-docs/overview/embedding/getting-started.md
7. https://cal.com/docs/api-reference/v2/event-types/list-event-types.md
8. https://developer.calendly.com/api-docs/calendly-api/event-types/get-event-type.md
9. https://squareup.com/us/en/appointments/pricing
10. https://developer.squareup.com/docs/bookings-api/what-it-is
11. https://docs.stripe.com/
12. https://marketplace.stripe.com/
13. https://acuityscheduling.com/pricing
14. https://developers.acuityscheduling.com/docs/embedding.md
15. https://developers.acuityscheduling.com/
16. https://cal.com/docs/llms.txt
17. https://cal.com/docs
18. https://cal.com/docs/api-reference/v2/stripe/get-stripe-connect-url.md
