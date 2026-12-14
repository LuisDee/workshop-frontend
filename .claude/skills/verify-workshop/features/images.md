---
summary: Covers `src/content/images/`, the alt rules that fail the build, and `ContentImage` output.
---

# Content images

Every image on a page comes from a file in `src/content/images/` with a described or decorative entry, and renders through `src/components/ContentImage.astro`. A missing description fails the build.

## Sub-features

- `image-described` an entry `{ "src": "./x.jpg", "alt": "..." }` yields `alt` trimmed.
- `image-decorative` an entry `{ "src": "./x.jpg", "decorative": true }` yields `alt=""`. Adding `alt` beside `decorative` fails.
- `image-alt-required` an entry with no alt, an empty alt, a whitespace alt, or an alt equal to the file name (with or without extension) fails `astro sync` and `astro build`. The output names the file and `alt:`.
- `image-render` `ContentImage` renders a `<picture>` with avif and webp sources, a fallback `<img>` with `width`, `height`, `loading="lazy"`, `decoding="async"`, `sizes` and `alt`. `priority` swaps lazy for eager.

## How to get to it (user POV)

- An author drops an image beside a new JSON file in `src/content/images/` and writes `alt` or `decorative: true`.
- A page author passes `entry.data` and a `sizes` string to `ContentImage`. A visitor sees the picture.

## Driving it with npm and node

Preconditions: `OFFLINE=true`. Do all of this in a scratch copy (`makeCopy` in `scripts/lib/scratch-copy.mjs`). Never add a page or a bad file to the repo.

- **Authoring.** Write `src/content/images/no-alt.json` with only `src`. `npx astro sync` exits non-zero in about 2 s and prints `no-alt.json` and `alt: write a description, or set decorative: true`. Add `"decorative": true` and it exits 0. `tests/unit/image-sync.test.ts` runs this.
- **Scratch render.** Add `src/pages/img.astro` that calls `getEntry('images', 'placeholder-studio')` and renders `<ContentImage image={entry.data} sizes="(min-width: 800px) 800px, 100vw" />`, then `npx astro build`. Read `.cloudflare/output/v1/workers/default/assets/img/index.html` and list `.cloudflare/output/v1/workers/default/assets/_astro/`.

Evidence: the scratch render exit 0 on 2026-12-13. The `<img>` carried `width="320" height="200" loading="lazy" decoding="async"`, `alt` and `sizes`, with `image/avif` and `image/webp` sources. `_astro/` held a 976 byte avif, a 726 byte webp, a 1426 byte jpg and the 1849 byte original.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npx vitest run tests/unit/image-sync.test.ts tests/unit/image-schema.test.ts tests/unit/images-budget.test.ts` exit 0, 3 files, 18 tests. The scratch render was not rerun. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- The build output is under `.cloudflare/output/v1/workers/default/assets/`, not `dist/client`.
- A source of 320 px wide gets one rendition per format at 320 w. A real photo gets a ladder of widths.
- Inside the content loader `src` is still the string `__ASTRO_IMAGE_<path>`, so the file name rule reads that string.
- The build prints `Missing required secrets ... STRIPE_SECRET_KEY` after `Complete!` when run with `OFFLINE=true` and no key. The files are written before it.
