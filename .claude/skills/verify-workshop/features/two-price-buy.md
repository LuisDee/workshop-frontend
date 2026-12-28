---
summary: Drive the capped and uncapped early offers, direct standard fallback, sellout and deadline on the static home page.
---

# Two-price buy

## Sub-features

- Both Buy links lead straight to the ticket whose price is shown. The ticket card includes a priced standard fallback while early leads and a standard address exists.
- Early has the deadline and both prices. Only a capped early offer mentions limited places. A full allocation switches to standard and says “Early bird has sold out.” until expiry. At expiry the early sentence disappears in either mode.
- A fresh availability answer selects the tier on load, visibility return and history restoration. A failed read keeps the price and makes the early offer's fallback visible. The browser clock can expire early without a response.
- The standard link gets the remaining pool. When one place remains and the early allocation has room, early gets that place. A total sellout shows the follow line.

## How to get to it (user POV)

Open `/`, read the hero and ticket, and follow each Buy link. With JavaScript off, use the priced standard link in the ticket card if the early checkout has closed.

## Driving it with Playwright

Run `node_modules/.bin/playwright test tests/e2e/early-bird-cap.spec.ts tests/e2e/buy-flow.spec.ts tests/e2e/offline-checkout.spec.ts --project=offline-desktop --project=phone-iphone-17`. The build checks are in `buy-link-build.test.ts` and `fake-checkout-build.test.ts`.

For capped wording use Node from `.nvmrc` and make an isolated fixture from the repository root.

```sh
demo=$(node --experimental-strip-types --input-type=module -e '
import {copySite,editJson} from "./tests/unit/support/build-copy.ts";
console.log(copySite(dir => editJson(dir+"/src/content/workshops/beginner-heels-workshop.json", w => {w.earlyBird.places=2})))')
(cd "$demo" && export OFFLINE=true && npm run build && node_modules/.bin/astro preview --host 127.0.0.1 --port 48761 --ignore-lock)
```

Open http://127.0.0.1:48761/ and use the browser console in that tab.

```js
const act = data => fetch('/offline/checkout-control', {
  method: 'POST', headers: {'Content-Type':'application/json'}, body:JSON.stringify(data)
}).then(r => r.json())
await act({action:'reset'})
await act({action:'sell', places:2})
```

Switch tabs and back. Expect standard on both links, the early sellout line and no counts. Sell the rest with `await act({action:'sell',tier:'standard',places:53})` and switch tabs again. Expect Sold out and the follow line. Reset and reload to start again. For uncapped wording omit the fixture edit and build from the repository root. Stop the preview with Ctrl-C.

## Gotchas

The fake clock in checkout and the browser clock are separate. To see standard-only HTML use `SOURCE_DATE_EPOCH=1798779600 npm run build` in the fixture with `OFFLINE=true`, then restart preview. Use the clock test in `early-bird-cap.spec.ts` for expiry in an open tab. The availability response may be cached for 30 seconds. A saved early checkout can remain payable until the deadline job actually runs.
