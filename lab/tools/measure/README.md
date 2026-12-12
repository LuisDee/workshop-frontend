Throwaway measurement scripts for task 3.1b. Run from a scratch directory with `node` and `playwright-core` resolvable.

- `cap.mjs` then `python3 -I con.py`: contrast at ten frames (dev server on 5199, needs a `meas/` folder).
- `perf.mjs`: fps and layout shift under 4x throttle (dev server on 5199). `limiter.mjs` switches B's filter, blend and scale off one at a time.
- `bytes.mjs`, `strip.mjs`, `nojs.mjs`: bytes at 390, filmstrips, JavaScript off and reduced motion (built pages from `vite preview` on 4173).
- `devices.mjs`: first screen on WebKit iPhone profiles (built pages on 4173). Phone runs use `devices['iPhone 17']`.
