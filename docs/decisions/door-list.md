# The door list

**Decision (owner, 2026-12-20).** A private page, `/admin/door-list`, shows who paid for the workshop. Only two people may open it. The owner asked for Google IAP. This page records why we use Cloudflare Access instead, and what the lock checks. The build is task 6.24. It ships closed. Nothing opens until the owner sets three values (see `docs/handover/door-list.md`).

## The idiom

Edge sign-in in front of the app, plus a token check inside the app. Cloudflare Access signs the visitor in and adds a signed token to each request. The Worker does not trust that the request passed through Access. It checks the token itself.

Read 2026-12-20:

- Validating the Access token: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/. The token travels in the `Cf-Access-Jwt-Assertion` header. The keys are at `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`. The algorithm is RS256. The `iss` claim equals the team domain and the `aud` claim holds the application tag. Access rotates keys about every 6 weeks and keeps the old ones for 7 days, so the page says to fetch the keys and never to hard-code them. Both of its code examples use `jose`.
- Self-hosted applications: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/. Access is deny by default. A visitor must match an Allow policy.
- One-time PIN: https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/. Cloudflare sends the PIN only when a policy allows the address.

## Choices

| Question | Choice | Rejected, and why |
| --- | --- | --- |
| Sign-in | Cloudflare Access, free plan | Google IAP: it fronts only apps that run on Google Cloud. This site runs on Cloudflare, so IAP has nothing to sit in front of. |
| Source of the list | Our payment record in D1 | Stripe: see the next section. |
| Token check | `jose` (`createRemoteJWKSet`, `jwtVerify`) | Hand-written signature code: a mistake there opens the page. `ctx.access`: it needs a Worker-level Access application and is not passed when static assets sit in front of the Worker, which is how this site is served. |
| Refusal answer | 404 with the site's ordinary 404 body | 401 and 403: they say the page exists. |
| Bypass | None | A dev flag: see below. |

## Why our record and not Stripe

The record in D1 is already fed by the Stripe webhook and by the scheduled reconciliation (`docs/decisions/payment-record.md`). The page folds the same rows with the same function the `npm run attendees` command uses, `ledgerView` in `src/record/derive.ts`. A test gives both the same rows and expects the same list.

Reading Stripe from the page would need a Stripe key on the Worker and a network call on every visit. The record needs neither. The page holds no Stripe key and makes no Stripe call.

## What the lock checks, in order

The page answers 404 unless every step passes. A step that fails stops the run, and the record is not read.

1. The team domain, the application audience tag and the allowed addresses are all set. A missing value is a refusal, never a pass.
2. The request carries `Cf-Access-Jwt-Assertion`.
3. The token verifies against the team's published keys. RS256 only. The issuer equals the team domain. The audience holds the tag. The token has not expired.
4. The token's email claim is on the Worker's own list. The comparison ignores case.

Only then does the page read the record.

## Why the address list is checked twice

The Access policy limits who can sign in. The Worker checks the same addresses again. A slip in the policy alone, such as a wrong rule or an extra address, must not open a page full of buyers' names. Two lists that must both agree make one mistake harmless.

The cost is one more value to keep in step. A person added to the policy but not to the Worker still gets 404. That is the safe failure.

## Why 404

A 401 or 403 tells a stranger the page exists. A 404 with the ordinary body tells them nothing. Every refusal looks like any other missing page. The Worker logs one reason code per refusal and nothing else. No token, address or buyer text reaches a log, a URL or `/api/client-error`.

## Why closed when the keys cannot be fetched

If the key fetch fails, the token cannot be checked. The page answers 404. An outage at Cloudflare costs the owner a retry. It never opens the page.

## Why no bypass flag

A flag that skips the check is one wrong environment value away from a public list of names. The repository is public, so the flag would also be easy to find. Tests reach the page by passing the verifier a key set made in the test. Local viewing stays with `npm run attendees`.

## What the page shows

Name, Instagram handle or "not given", ticket, amount, time paid, state, and the count of places taken against the capacity in the content file. It shows the buyer's email address, the one Stripe collected at Checkout, because the owner asked for it on 2026-12-20. It adds no card detail, postal address, phone number or Stripe id. The email makes the list more sensitive, so the lock is the only protection and the rules above do not change.

2026-12-20: the owner asked for the email on the list, in these words: "jkust names na d emails and amount paid and ig handle if given and date". The workshop facts are read after the lock passes, so a stranger gets the 404 whatever the content folder holds. A failure while building the list gives the 503 page.

`/admin` and `/admin/` go through the same lock (`lock()` in `src/admin/door-list-handler.ts`). A signed-in organiser is sent to `/admin/door-list` with a 302. A stranger gets the same 404 as for the list, with no `Location` header, and nothing is read. `/admin` is in `runWorkerFirst` next to `/admin/*`, so the Worker answers it and the admin headers apply.

Times are in Los Angeles time, because the workshop is held there and the door staff read the clock there.

Every answer carries `Cache-Control: no-store`, `X-Robots-Tag: noindex` and `Referrer-Policy: no-referrer`. The route is not in `robots.txt` or the sitemap, and no page links to it.

The page only reads. Rule 14 in `AGENTS.md` holds.
