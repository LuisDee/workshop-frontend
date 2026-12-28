---
summary: Drive the capped and uncapped early offers, direct standard fallback, sellout and deadline on the static home page.
---

# Two-price buy

## Sub-features

- Both Buy links lead straight to the ticket whose price is shown. When early leads and a verified standard address exists, the fallback link reads `buy a standard ticket for $65`. Check it fits one line on the phone without script.
- Early has the deadline and both prices. The capped hero reads `$50 early bird, until 31 December EST or sold out`. Without a cap it reads `$50 early bird, until 31 December EST`. A full allocation or the deadline switches to standard, and the card says “Early bird has sold out.” Without a cap the early sentence disappears at the deadline. The page never says “limited places”.
- Apply the tier on load, visibility return and history restoration even with a skewed clock. Ignore older server timestamps. A failed or unknown read keeps the price and shows the early offer's fallback. A known answer hides it, even after 30 seconds. The browser clock can expire early without a response.
- The standard link gets the remaining pool. When one place remains and the early allocation has room, early gets that place. Sellout or closure selects standard and hides the fallback. Only a fresh sellout or closure shows the follow line.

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

Switch tabs and back. Expect standard on both links, the early sellout line and no counts. Sell the rest with `await act({action:'sell',tier:'standard',places:53})` and switch tabs again. Expect Sold out, the follow line, standard on both links and no fallback. Reset and reload to start again. For uncapped wording omit the fixture edit and build from the repository root. Stop the preview with Ctrl-C.

## Gotchas

The fake clock in checkout and the browser clock are separate. To see standard-only HTML use `SOURCE_DATE_EPOCH=1798779600 npm run build` in the fixture with `OFFLINE=true`, then restart preview. Use the clock test in `early-bird-cap.spec.ts` for expiry in an open tab. The availability response may be cached for 30 seconds. A saved early checkout can remain payable until the deadline job actually runs.
