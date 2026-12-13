# Workshop page verification map

This directory is the maintained source for verifying what a visitor sees and does on the workshop page, and the tools behind it. Read the index, run the matching journey, and name its evidence in your report.

## Baseline preconditions

- Node matches `.nvmrc` and `OFFLINE=true` is set. `npm run doctor` passes, or its failures are understood (see `SKILL.md`, Doctor).
- The page journeys run against a preview you started with `SKILL.md`, Launch, on `http://127.0.0.1:<port from evidence/server.port>`.
- Never stop a preview or dev server another session started. Use `--ignore-lock` and your own port.

## Driving conventions

- Run every command from the repo root. Take phone sizes from `scripts/phones.mjs` through `profiles.mjs`, never type one (AGENTS.md rule 12).
- Prefer `data-testid`, roles and accessible names over CSS selectors.
- Never Read a full-size screenshot. Scale a contact sheet to 1000 px or ask a subagent.

## Proof and skip reporting

- Report the command, its exit code and the file it wrote, as each feature's `Evidence` line does.
- A failing journey is reported as failing and recorded in that feature's `Gotchas`. Do not weaken it.
- Report an unreachable path with the command tried and the missing prerequisite.

## Features

- [Placeholder page](./placeholder.md) covers `/`: title, buy link, no overflow, no console error, on desktop and every phone profile.
- [Scroll scene](./scroll-scene.md) covers the frozen scene, `window.__motion`, reduced motion, JavaScript off and the filmstrips.
- [Security headers](./security-headers.md) covers the five headers, the page policy and the `noindex` check on the preview host.
- [Hero lab](./hero-lab.md) covers the three throwaway heroes in `lab/` on every profile.
- [Media command](./media-command.md) covers `npm run media` and `npm run media:check`.
- [Page shell](./page-shell.md) covers the layout every page shares: head metadata, canonical link, `noindex` rules, landmarks, skip link and the footer policy links.
- [Status pages](./status-pages.md) covers `/thanks/`, `/cancelled/` and the 404 page: the words, no payment claim, `noindex`, headers and JavaScript off.
- [Availability endpoint](./availability.md) covers `GET /api/availability/<slug>`: places left, sold out, unknown on any failure, the 30 second cache and no key in the answer.
- [Offline checkout](./offline-checkout.md) covers the fake checkout at `/offline/checkout/<slug>`: pay, declined, expired, sold out, back and the control.
- [Content images](./images.md) covers `src/content/images/`, the alt rules that fail the build, and `ContentImage` output.
- [Contact](./contact.md) covers the contact region on `/`: the email link, one Instagram link per host, JavaScript off and the link format rules.
- [Workshop block](./workshop-block.md) covers the facts block on `/` and the offline `/offline/workshop-block/<state>/` pages: title, time with zone, venue, price with code, early bird, availability wording, JavaScript off.
