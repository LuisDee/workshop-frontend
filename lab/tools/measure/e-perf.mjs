/* eslint-disable -- throwaway measurement script, see README.md */
// Frame rate while scrolling the whole page with footage playing, WebKit, iPhone 17 profile, three runs
// per state. States: glass on with the footage as shot, glass on tinted lilac, glass off (backdrop-filter removed).
// This is desktop WebKit on a Mac, not an iPhone GPU, so it ranks the states and does not predict an iPhone's number.
// Usage: node e-perf.mjs <outFile.json> [pages]. Dev server on 5199 or BASE=...
import { webkit, devices } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const outFile = process.argv[2];
const pages = (process.argv[3] || 'e1,e2,e3').split(',');
const STATES = {
  'glass, as shot': { tint: 'shot', glass: true },
  'glass, lilac': { tint: 'lilac', glass: true },
  'no glass, as shot': { tint: 'shot', glass: false },
};
const b = await webkit.launch();
const out = [];
for (const pg of pages)
  for (const [name, st] of Object.entries(STATES))
    for (let run = 1; run <= 3; run++) {
      const ctx = await b.newContext(devices['iPhone 17']);
      const p = await ctx.newPage();
      await p.goto(`${BASE}/${pg}.html`);
      await p.evaluate(
        (t) => (document.getElementById(`tint-${t}`).checked = true),
        st.tint,
      );
      if (!st.glass)
        await p.addStyleTag({
          content:
            '*{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}',
        });
      await p.waitForTimeout(3500);
      const r = await p.evaluate(async () => {
        const H = document.documentElement.scrollHeight - innerHeight;
        const vids = [...document.querySelectorAll('video')].filter(
          (x) => !x.paused,
        );
        const t0 = vids.map((x) => x.currentTime);
        const frames = [];
        let last = performance.now();
        const start = last;
        const dur = 9000;
        await new Promise((res) => {
          function f(t) {
            frames.push(t - last);
            last = t;
            scrollTo(0, H * Math.min(1, (t - start) / dur));
            if (t - start < dur) requestAnimationFrame(f);
            else res();
          }
          requestAnimationFrame(f);
        });
        frames.shift();
        const s = [...frames].sort((a, b) => a - b);
        const sum = frames.reduce((a, b) => a + b, 0);
        return {
          fps: +((frames.length / sum) * 1000).toFixed(1),
          p95ms: +s[Math.floor(s.length * 0.95)].toFixed(1),
          maxms: +s[s.length - 1].toFixed(1),
          over20: s.filter((x) => x > 20).length,
          playing: vids.length,
          advanced:
            vids.length > 0 && vids.every((x, i) => x.currentTime !== t0[i]),
          dropped: vids.map(
            (x) => x.getVideoPlaybackQuality().droppedVideoFrames,
          ),
        };
      });
      out.push({ page: pg, state: name, run, ...r });
      console.log(JSON.stringify(out.at(-1)));
      await ctx.close();
    }
await b.close();
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
