---
summary: Covers `npm run media` and `npm run media:check`.
---

# Media command

`npm run media` turns the source clips named in `media/manifest.json` into the web renditions the hero plays: two AV1 and two H.264 files (540 px for phones, 720 px for full) and two posters per loop, under `public/media/<loop>/`. `npm run media:check` verifies those files without writing.

## Sub-features

- `media-render` `npm run media` writes `phone.av1.mp4`, `full.av1.mp4`, `phone.h264.mp4`, `full.h264.mp4`, `phone.jpg` and `full.jpg` per loop, each under its byte budget.
- `media-check` `npm run media:check` exits 0 when every file exists and matches, 1 with one line per problem otherwise.
- `media-stale` files in `public/media` that the manifest no longer lists are printed as `stale:`.
- `media-doctor` ffmpeg is required. A missing ffmpeg stops the command with the fix.

## How to get to it (user POV)

- A maintainer runs `npm run media` after changing `media/manifest.json` or the source clips, and commits nothing from `media/source/`.
- A visitor never runs it. The page loads the files it writes.

## Driving it with npm and node

Preconditions:

- `ffmpeg` is on the PATH (`npm run doctor`, the `ffmpeg` line). Do not install it for this journey.
- Source clips live in `media/source/` (ignored by git) or in the folder `MEDIA_SOURCE_DIR` names. Today `media/source/` does not exist, and `media/manifest.json` has no loops. Clips are in `~/dev/workshop-fleet/media/source/`.

- **The committed manifest.** Run `npm run media:check | tee evidence/media-check.txt` then `npm run media | tee evidence/media-run.txt`. Both print `0 loops` and exit 0, and `public/media` is not created.
- **A real render in a scratch folder.** Write a manifest with one loop in the scratchpad (name `verify-loop`, `source` the file name `mixkit-42444-1080.mp4`, `sha256` from `shasum -a 256`, `start` 0, `length` 2). Run `MEDIA_SOURCE_DIR=~/dev/workshop-fleet/media/source node scripts/media.mjs --manifest <scratch>/manifest.json --out <scratch>/out`. It prints one line per file and `media: 6 files for 1 loops`, exit 0, in about 12 s. Then run it with `--check` (exit 0, `1 loops, 0 problems`) and with `MEDIA_SOURCE_DIR=/nonexistent --out <empty folder>` (exit 1, six `is missing` lines).

Evidence: `npm run media:check` exit 0, wrote `evidence/media-check.txt` (`media:check 0 loops, 0 problems`). `npm run media` exit 0, wrote `evidence/media-run.txt` (`media: 0 files for 0 loops`, nothing under `public/media`). The scratch render exit 0, wrote `evidence/media-render.txt` (six files, sizes 6 to 44 KB against budgets of 50 to 960 KB), `--check` exit 0, and the missing-output check exit 1. Run 2026-12-13.

Re-driven 2026-12-13 (task 7.8) on a local build of `main` (`f9f5250`), Node 22.23.4, `OFFLINE=true`: `npm run media:check` exit 0 (`media:check 0 loops, 0 problems`) and `npm run media` exit 0 (`media: 0 files for 0 loops`). The scratch render was not rerun. Table: `docs/evidence/7.8/README.md`.

## Gotchas

- With the committed empty manifest both commands pass and prove only the wiring. A real render needs a manifest with a loop, so use `--manifest` and `--out` in a scratch folder. Do not add a loop to the committed manifest to run this journey.
- Each output is deterministic (bit-exact flags). Two renders of the same input give the same bytes, so a `--check` after a render is meaningful.
- The AV1 renditions use `libsvtav1`. An ffmpeg build without it fails the render with the encoder error, which is a setup problem.
- Run it from the repo root. `media/source/` missing is not an error until a loop names a file there.
