# Media

Task 4.1. Recorded 2026-12-12. Where the files live is decided in `hosting.md` section 6.

## What ships

For each loop in `media/manifest.json`, `npm run media` writes six files to `public/media/<name>/`:

| File | Codec | Width | Budget |
| --- | --- | --- | --- |
| `phone.av1.mp4` | AV1, `video/mp4; codecs="av01.0.04M.08"` | 540 | 400,000 B |
| `full.av1.mp4` | AV1, `video/mp4; codecs="av01.0.05M.08"` | 720 | 560,000 B |
| `phone.h264.mp4` | H.264 High, `video/mp4; codecs="avc1.64001f"` | 540 | 600,000 B |
| `full.h264.mp4` | H.264 High, `video/mp4; codecs="avc1.64001f"` | 720 | 960,000 B |
| `phone.jpg` | JPEG, `-q:v 6` | 540 | 50,000 B |
| `full.jpg` | JPEG, `-q:v 6` | 720 | 70,000 B |

The table of settings is `scripts/video/renditions.mjs`. It is the only place codec settings live. The codec strings were read from the encoded files (the `av1C` level and the H.264 profile and level from ffprobe) and a unit test checks every rendered file against them.

`<source>` order: AV1 first, H.264 last. A browser takes the first type it can play. `sourcesFor('phone')` returns the list in that order for task 5.2. Output width is the smaller of the tier width and the source width, rounded down to an even number. Nothing is upscaled. No output has an audio track.

Budgets hold for a loop of at most 6 s.

## Codec choice

Sources, read on the dates shown:

- MDN, "Web video codec guide", read 2026-11-05.
- caniuse AV1, HEVC, WebP and AVIF pages, fetched 2026-12-12 (read through the page data file, https://github.com/Fyrd/caniuse/tree/main/features-json).

- AV1 is in. caniuse shows full support for 81.0% of users and partial support for 15.2%. The partial entries are Safari and iOS, which decode AV1 only on devices with a hardware decoder. That is why H.264 stays as the last `<source>`.
- H.264 is in. It plays everywhere and is the fallback for the 15.2% above.
- HEVC is out. caniuse shows full support for 17.9% and partial for 76.9%, mostly "hardware only" in Chrome, Edge and Firefox. A browser may take it and then fail to decode.
- VP9 is out. AV1 plus H.264 already cover every browser in the caniuse tables, so a third file adds bytes in the repo and an encode for no visitor (inferred, not measured).
- WebP and AVIF are out for the poster. They are image formats at 97.2% and 96.6% support, so a JPEG fallback would still be needed. One JPEG is enough for a first frame under 50 kB.

## Measured table

One 6 s stand-in window of the reel (start 20 s), source 720x1280, ffmpeg 8.1.2, libx264 `-preset slow`, libsvtav1 `-preset 6 -svtav1-params lp=1`. Bytes of the muxed file.

| Codec | Width | CRF | Bytes |
| --- | --- | --- | --- |
| H.264 | 540 | 24 | 765,436 |
| H.264 | 540 | 28 | 483,903 |
| H.264 | 540 | 32 | 317,770 |
| H.264 | 720 | 24 | 1,183,726 |
| H.264 | 720 | 28 | 789,381 |
| H.264 | 720 | 32 | 521,266 |
| AV1 | 540 | 34 | 489,197 |
| AV1 | 540 | 40 | 336,367 |
| AV1 | 540 | 46 | 234,522 |
| AV1 | 720 | 34 | 660,184 |
| AV1 | 720 | 40 | 451,591 |
| AV1 | 720 | 46 | 312,972 |

Visual check. H.264 CRF 32 shows block edges in the hair. AV1 CRF 46 is the softest. The choice is H.264 CRF 28 and AV1 CRF 40. The pipeline reproduces the CRF 28 and CRF 40 rows byte for byte (see the last section).

Budgets are the measured bytes with 19 to 24% headroom, rounded: AV1 phone 336,367 to 400,000, AV1 full 451,591 to 560,000, H.264 phone 483,903 to 600,000, H.264 full 789,381 to 960,000.

These numbers come from one 6 s stand-in window. Re-measure the table and the budgets when task 3.1b hands over the real loops.

### Explaining the number

- Noise floor. A repeat run gives the same sha256 for every output, so the spread is 0 bytes on one machine and one ffmpeg build. A difference between two rows is the setting, not noise.
- Limiter. Content detail. The window has hair and a bulb wall, both fine texture that costs bits at any CRF. A calmer window would sit well under these budgets and a busier one would go over. Width and CRF move the bytes in the table, and the scene sets how far.

## Poster

One frame at the start of the loop, scaled to the tier width, `-frames:v 1 -c:v mjpeg -q:v N`. SSIM is against a lossless PNG of the same frame at the same width.

| Width | -q:v | Bytes | SSIM |
| --- | --- | --- | --- |
| 540 | 4 | 45,794 | 0.979 |
| 540 | 6 | 35,843 | 0.973 |
| 540 | 8 | 30,038 | 0.966 |
| 540 | 10 | 26,437 | 0.960 |
| 720 | 4 | 64,487 | 0.982 |
| 720 | 6 | 51,266 | 0.977 |
| 720 | 8 | 43,382 | 0.971 |
| 720 | 10 | 38,808 | 0.967 |

Choice: `-q:v 6`. Going from 6 to 4 costs 10 kB at 540 for 0.006 SSIM. Going from 6 to 8 saves 6 kB and drops 0.007. The poster is judged by SSIM here, not by eye, because the frame shows real people and the raw reel stays unviewed outside ffmpeg.

## What the phone hero costs on a slow connection

Lighthouse's mobile preset simulates Slow 4G with 1,638.4 Kbps throughput and 150 ms round trip, "1.6Mbps down" in its text. Source: Lighthouse throttling docs, https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md, opened and read 2026-12-12.

At 1.6 Mbps (200,000 B/s), payload only, no round trips:

- AV1 phone, 336,367 B: 1.7 s.
- H.264 phone, 483,903 B: 2.4 s.
- Phone poster, 35,843 B: 0.2 s.

So the poster paints after about 0.2 s plus a round trip, and the clip finishes after about 1.9 s (AV1) or 2.6 s (H.264) on this connection. The hero never waits for the video, because the buy control is a plain link (AGENTS.md rule 1). These figures are for the stand-in window and move with the real loops.

## ffmpeg minimum

`npm run media` needs ffmpeg and ffprobe 5.1 or newer with the libsvtav1, libx264 and mjpeg encoders. It fails with one line otherwise. `npm run doctor` runs the same check.

Why 5.1. The Changelog has no line for the flags, so the minimum comes from the FFmpeg git history: libsvtav1 `-svtav1-params` (commit c33b40488) and the `-crf` option (commit 1dddb930a) are in tag n5.1 and not in n5.0, checked with the GitHub compare API on 2026-12-12. The Changelog does list "AV1 encoding support SVT-AV1" under 4.4. Local is 8.1.2. The apt package on Ubuntu noble is 6.1.1 and its libavcodec60 depends on libsvtav1enc1d1 and libx264-164 (packages.ubuntu.com, read 2026-12-12).

## Determinism and idempotency

Flags after `-i`: `-an -map_metadata -1 -map_chapters -1 -fflags +bitexact -flags:v +bitexact -threads 1 -movflags +faststart -pix_fmt yuv420p`, with `-svtav1-params lp=1` and `-preset 6` for AV1 and `-preset slow` for x264. libvpx changed its bytes on every run when `-fflags +bitexact` sat before `-i`, so none of them sit there. Bytes are stable only for the same ffmpeg and encoder build on one machine. CI (ffmpeg 6.1) does not produce the bytes a laptop (8.1.2) does, so the tests assert properties and encode twice on one machine.

- The source sha256 is checked against the manifest before any encode. A mismatch stops with one line and writes nothing.
- Each file is written to `<file>.tmp` and renamed. A `*.tmp` left by a crash is deleted at the next start.
- Two runs converge to the same bytes. Outputs of loops removed from the manifest are kept and printed as `stale: <path>`.

## The E4 front page reel (task 3.1g, 2026-12-13)

`public/media/reel/` holds the muted web renditions the E4 front page plays: `hero` and `floor` (AV1 and H.264) and `intro` (H.264 only), each with a poster. `hero` and `floor` have no audio stream and no sound control. `intro.h264.mp4` has one (see "Intro sound" below).

Sizes: hero 560,657 B AV1 and 699,800 B H.264, floor 1,004,042 B AV1 and 1,097,766 B H.264, posters 36 to 59 kB. `intro.h264.mp4` is 7,630,446 B, over the 1 MB budget. It stays because the owner wants the full intro on the page, and it costs nothing until a visitor presses play: `preload="none"` with a poster, and it is not in the first paint. The hero loop is the only clip a visitor downloads without asking, and only after script runs. These files are not made by `npm run media`, so the budgets above do not apply to them. Replace them with proper loops when the final design lands.

### Intro sound (owner decision, 2026-12-13)

The owner decided that the embedded intro video plays with the reel's own soundtrack (licensed music). Sound is only on the intro. The hero and floor loops stay silent, and the page has no sound control for them. This replaces the older wording that no clip has audio: it no longer applies to the intro, and still applies to every other clip.

- Source: `steph-deja-reel.mp4`, 720x1280, about 75 s, with AAC audio. It stays outside git (kept in the fleet media folder). Only the rendition is committed.
- Rendition: `public/media/reel/intro.h264.mp4`, the whole reel (same cut as before) at 540x960, H.264 High CRF 28 `veryslow`, plus AAC stereo 96 kbps, `+faststart`. 8,517,117 B (was 7,630,446 B without audio). Exactly one audio stream, checked by `tests/unit/reel-audio.test.ts`, which also checks that every hero and floor file has none.
- Budget: the old 1 MB budget does not bind the intro. The file is `preload="none"` with a poster, so a visitor downloads it only when script starts it in view or when they press play.
- Behaviour: the video has the `muted` attribute and starts muted. With script and motion allowed it autoplays muted and loops while at least half in view. With reduced motion it does not autoplay. Native controls stay, so it plays with JavaScript off. A real `<button>` "Sound on" / "Sound off" (`aria-pressed`) toggles `video.muted` and works with Enter and Space, with reduced motion too.
