---
summary: Covers `/admin/door-list`, the private page that lists who paid, closed with a plain 404 unless a valid Cloudflare Access token for an allowed address arrives.
---

# Door list

`/admin/door-list` lists who paid for the workshop, read from the payment record in D1. A visitor sees only the site's ordinary 404. Sources: `src/pages/admin/`, `src/record/derive.ts`, and the door list lock. Design: `docs/decisions/door-list.md`. Owner steps: `docs/handover/door-list.md`.

## Sub-features

- `door-list-closed` no header, a malformed or badly signed token, a wrong audience or issuer, an expired token, `alg` none, an off-list address, any one of the three values missing, and a key fetch failure each answer 404 with the ordinary 404 body. Neither the record nor the workshop facts are read, and the answer holds no buyer email. A stranger gets the same 404 whatever the content folder holds.
- `door-list-open` a valid token for an allowed address gets the list. Each row shows name, email address or "not given", Instagram handle or "not given", ticket, amount, time paid in Los Angeles time and state. The page shows the places taken against the capacity.
- `door-list-corrected-email` after an organizer edits a customer's email in the Stripe Dashboard, the row shows the new address, and so does `npm run attendees`. A cleared email shows "not given". Places, amounts, states and order do not change.
- `door-list-empty-and-unreadable` no bookings gives one plain line. An unreadable record, unreadable workshop facts or a failure while building the list gives a plain message and HTTP 503, never a partial list.
- `door-list-headers` every answer, allowed or refused, carries `Cache-Control: no-store`, `X-Robots-Tag: noindex` and `Referrer-Policy: no-referrer`.
- `door-list-index` a valid token for an allowed address that opens `/admin` or `/admin/` is sent to `/admin/door-list` with a 302. Every refusal the lock has answers the same ordinary 404 as the list, with no `Location` header, and reads nothing. Both answers carry the three admin headers.
- `door-list-hidden` the route is not in `robots.txt` or the sitemap, and no page links to it.

## How to get to it (user POV)

- The owner sets up Cloudflare Access and the three Worker values (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUDIENCE`, `ACCESS_ALLOWED_EMAILS`), signs in with a one-time code, and opens `/admin/door-list` on a phone at the door.
- Anyone else, and the owner before setup, gets the plain 404.

## Driving it

Preconditions:

- No browser and no live Access. The proof in this task is the unit run. The live journey needs the owner's Access setup and is not run here.

- **Corrected email.** `npx vitest run tests/unit/email-correction.test.ts -t "must hold 8"`. Exit 0: the door list and the command show the same corrected address.
- **Spec.** `npx vitest run tests/unit/door-list-*.test.ts`. Exit 0. The tests make a key pair, sign tokens with it and hand the verifier that key set. They use `example.com` addresses and a made-up team domain.
- **Journey.** After the owner's setup, open `https://<your site>/admin/door-list` signed out and see the 404. Sign in with an allowed address and see the list. Sign in with a third address and see the 404. Local viewing stays with `npm run attendees`.

In the live journey, also open `https://<your site>/admin` signed in and see the door list, and signed out and see the 404.

Evidence: the spec run exit 0. The live journey is not run.

## Gotchas

- A missing value, a wrong audience and an off-list address all look the same from outside. The Worker log holds one reason code per refusal.
- The Access policy and `ACCESS_ALLOWED_EMAILS` must hold the same two addresses.
- The secrets take effect only after a deploy.
