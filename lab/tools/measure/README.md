Throwaway measurement scripts for task 3.1b. Run from a scratch directory with `node` and `playwright-core` resolvable.

- `cap.mjs` then `python3 -I con.py`: contrast at ten frames (dev server on 5199, needs a `meas/` folder).
- `perf.mjs`: fps and layout shift under 4x throttle (dev server on 5199). `limiter.mjs` switches B's filter, blend and scale off one at a time.
- `bytes.mjs`, `strip.mjs`, `nojs.mjs`: bytes at 390, filmstrips, JavaScript off and reduced motion (built pages from `vite preview` on 4173).
- `faces.mjs`, `faces-all.sh`, `clip.mjs` (task 3.1c): face band, clipping and buy bar checks on WebKit device profiles at three safe areas, and with JavaScript off and reduced motion. Dev server on 5199. These replace `devices.mjs`.
- `strip.mjs`: filmstrips. B and D filmstrips in 3.1c were joined from `faces.mjs` screenshots, see the README open items.
- `e-check.mjs`, `e-contrast.mjs`, `e-perf.mjs`, `e-strip.mjs` (task 3.1d): checks, text contrast on playing footage, frame rate and filmstrips for E1 to E3. They need `playwright-core` and `sharp` from the repository root and the dev server on 5199.
- `e4-scene.mjs` (task 3.1e): E4's What to expect steps at fixed progress on four profiles, contrast of the step text, and the plain list with JavaScript off and with reduced motion. `e-check.mjs`, `e-perf.mjs` and `e-strip.mjs` take `e4` as a page.
- `e4-rail.mjs <label> <outDir>` (task 3.1e): geometry of E4's progress marker against the card and the glyphs at three fixed progress values on iPhone 17 and desktop, phone shots named `e4-rail-<label>-<p>.png`, and the plain list with JavaScript off and reduced motion.
