# Security headers and content security policy

Decided 2026-12-12 for task 2.12. Astro 7.5.1, `@astrojs/cloudflare` 15.0.0, Workers static assets.

## The goal

The page loads and runs only what we ship ourselves. A script, frame or request from another origin is refused by the browser. Browser tests prove it (`tests/e2e/security-headers.spec.ts`).

## What is allowed

| Kind | Allowed | Source of the rule | Why |
| --- | --- | --- | --- |
| Script | our origin, plus the sha256 hashes Astro computes for its own inline scripts | `script-src 'self' 'sha256-...'` added by Astro | No `unsafe-inline`, no `unsafe-eval`. A script we did not build is refused. |
| Style | our origin, plus Astro's computed hashes | `style-src 'self' ...` added by Astro | Inline `<style>` blocks are hashed. No `style="..."` attributes in templates. GSAP and Lenis set styles through the browser's style object, which the policy does not restrict. |
| Font | our origin | falls back to `default-src 'self'` | No font is shipped yet. When one is, it is self hosted, so no new entry. |
| Image | our origin and `data:` | `img-src 'self' data:` | `data:` covers small inlined images. |
| Media | our origin | `media-src 'self'` | The teacher's video is self hosted. |
| Connect, worker, manifest | our origin | falls back to `default-src 'self'` | Nothing else is fetched from the page. |
| Object, base, form action | none, our origin, our origin | `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` | These do not fall back to `default-src`, so each is set. |
| Stripe | no entry | none | See below. |
| Cal.com | no entry | none | Private lessons are deferred. Add an entry when that task lands. |

### Stripe needs no entry

Buying is a plain `<a href>` to a Stripe Payment Link (AGENTS.md rule 1). A link click is a navigation, and CSP does not govern navigations. Stripe's page then loads under Stripe's own policy, not ours. `form-action` only covers forms we render, and we render none that post to Stripe.

No Stripe page states this outright. The closest are https://docs.stripe.com/payment-links/buy-button, which lists CSP entries only for the embedded buy-button script (a script we do not use), and https://docs.stripe.com/security/guide. If the embedded buy button or Stripe.js is ever added, that task adds the entries Stripe lists and a test for them.

## Standard headers

All set in `public/_headers` under the rule `/*`. That file is the source for static assets, and `src/headers.ts` repeats the same values for Worker responses (see below). The Cloudflare adapter merges its own `/_astro/*` Cache-Control rule into it at build.

| Header | Value | Reason |
| --- | --- | --- |
| `Content-Security-Policy` | `frame-ancestors 'none'` | Refuses framing by any site, which stops clickjacking on the buy button. A meta tag cannot carry `frame-ancestors`, so this one directive has to be a real header. |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | Browsers stay on HTTPS for a year. No `preload`: the workers.dev domain is shared and not ours to preload. |
| `X-Content-Type-Options` | `nosniff` | The browser trusts the declared content type, so an uploaded or mistyped file is not run as a script. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Other sites see only our origin, never the path or query. |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` | The page uses none of these. Stripe's page handles payment in its own context. |

## Worker responses

An on-demand route exists now (`/api/availability/*`), so the Worker answers some requests. `public/_headers` applies only to static assets, so it never reaches those responses, including the Worker's own 404 for a missing asset such as `/_astro/anything.js`.

Astro middleware (`src/middleware.ts`) sets the same five headers on every response the Worker produces: endpoints and Worker served 404s. The values live once in `src/headers.ts`. A header the response already carries is left alone, so none is sent twice. `public/_headers` keeps covering static assets, and a unit test fails if its `/*` block and `src/headers.ts` ever differ.

## The idiom

Astro's own `security.csp` option (astro.config.mjs). At build, Astro hashes every inline script and style it emits and writes the policy into a `<meta http-equiv="content-security-policy">` tag in each prerendered page. The directives we add are listed in the config. The result for the current page is `default-src 'self'; img-src 'self' data:; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; script-src 'self' 'sha256-...'; style-src 'self'`. The built page lists five script hashes for Astro's own runtime scripts even though the page ships no inline script today.

Plus `public/_headers` for the headers a meta tag cannot carry.

Why not nonces. A nonce must be new on every response. This is a static site, served as files by the assets layer, so no code runs per request to make one.

Why not one hand written header. The page's inline scripts and styles change with each build. A hand kept list of hashes goes stale and breaks the page, or gets loosened to `unsafe-inline`. Astro computes the hashes from the build output.

## Note for the deploy task (8.x)

Local preview runs the same Workers runtime and applies `_headers`, but it is not the Cloudflare edge. On the real URL, recheck these.

1. `curl -I` the page and a `/_astro/` asset. All five headers are present with the exact values above, once each.
2. The merged `_headers` (our rule plus the adapter's `/_astro/*` rule) is present in the deployed assets.
3. The Cloudflare edge does not strip or duplicate the `Content-Security-Policy` header.
4. HSTS on workers.dev or a custom domain. Keep `max-age=31536000; includeSubDomains`. Add `preload` only on an apex domain we own, after deciding that on purpose.
5. The meta tag survives the edge. HTML minification, Rocket Loader, email address obfuscation and any auto injected script change the page and break the hashes. Keep them off, or the page fails its own policy.
6. Zero console violations on the real URL, in a real browser.
7. Framing is refused from another origin (embed the live URL in a page on a different host).

The Cloudflare Free plan limits and the 25 MiB per asset limit are unrelated to this work.
