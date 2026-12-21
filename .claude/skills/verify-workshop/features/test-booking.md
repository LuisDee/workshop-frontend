---
summary: Covers the free test booking (task 6.26): the owner books with the promotion code on the unlisted test link, and the record shows it under TEST BOOKINGS, sends one email, and leaves the places unchanged.
---

# Test booking

The owner makes one real booking that costs nothing, to see Checkout, Stripe's notification, the payment record and the confirmation email work on the live account. The booking is a `payment` row with status `paid` (what Stripe sends for a 100% off order) or `no_payment_required`, and amount 0. It is never an attendee and never a place. Code: `src/record/derive.ts` (`isTestBooking`, `testBookings`), `src/record/reconcile.ts`, `src/record/attendees-render.ts`, `src/email/render.ts`. Nothing is stored as a flag (rule 14).

## Sub-features

- `test-booking-not-a-place` the row is in `testBookings`, not in `attendees`, and the reconciliation does not count it in `stripePlaces`. Ten test bookings leave `complete` true.
- `test-booking-listed` `npm run attendees <slug>` prints them under `TEST BOOKINGS (not counted, they hold no place)`, after the count.
- `test-booking-email` one confirmation email by the existing trigger, `Paid: $0.00` and one line saying it is a test booking that holds no place.
- `test-booking-paid-on-test-link` a buyer who pays full price on the test link is an ordinary attendee and takes a place.

## How to get to it (by hand, after the sync has made the test link)

1. Run `npm run stripe:sync`. It prints that the promotion code exists. Read the code in the Stripe Dashboard under Coupons. Never write it in the repository or a chat.
2. Open the test link from the Dashboard Payment Links list (the page does not link to it). On the sandbox, open it with `?prefilled_email=you%2Bno_cost_orders@example.com`, because Stripe only lets a code take a sandbox total to zero for an email ending `+no_cost_orders` (docs.stripe.com/payments/checkout/no-cost-orders, read 2026-12-20). Enter a name, enter the code, finish with no card. A live account created before 2023-08-17 must first allow no-cost orders in Dashboard Checkout settings.
3. Run `npm run attendees <slug>`. The booking is under TEST BOOKINGS and the `Places:` number did not move.
4. Check the inbox for one email with `Paid: $0.00` and the test line. `/api/record/status` place numbers did not move.

## Driving it offline

- **Journey.** `npx vitest run tests/unit/record-test-booking.test.ts` drives a no-cost session through the real classifier, the Miniflare ledger, the reconciliation and the drain.
- Not driven: a real free Checkout on Stripe. The overseer does it once on the sandbox after the merge.
