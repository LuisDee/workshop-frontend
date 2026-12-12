/* eslint-disable -- throwaway measurement script, see README.md */
import { chromium } from 'playwright-core';
const b = await chromium.launch();
const out = [];
for (const v of ['b', 'd'])
  for (const w of [390, 1440])
    for (let run = 0; run < 3; run++) {
      const ctx = await b.newContext({
        viewport: { width: w, height: w === 390 ? 844 : 900 },
        deviceScaleFactor: w === 390 ? 2 : 1,
      });
      const p = await ctx.newPage();
      const cdp = await ctx.newCDPSession(p);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await p.addInitScript(() => {
        window.__cls = 0;
        new PerformanceObserver((l) => {
          for (const e of l.getEntries())
            if (!e.hadRecentInput) window.__cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await p.goto(`http://127.0.0.1:5199/${v}.html`);
      await p.waitForTimeout(4000);
      const r = await p.evaluate(async () => {
        const H = document.documentElement.scrollHeight - innerHeight;
        const vids = [...document.querySelectorAll('video')].filter(
          (x) => x.currentTime > 0 || !x.paused,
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
            const k = Math.min(1, (t - start) / dur);
            scrollTo(0, H * k);
            if (t - start < dur) requestAnimationFrame(f);
            else res();
          }
          requestAnimationFrame(f);
        });
        frames.shift();
        const s = [...frames].sort((a, b) => a - b);
        const q = vids.map((x) => x.getVideoPlaybackQuality());
        return {
          n: frames.length,
          fps: frames.length / (frames.reduce((a, b) => a + b, 0) / 1000),
          p95: s[Math.floor(s.length * 0.95)],
          max: s[s.length - 1],
          over20: s.filter((x) => x > 20).length,
          cls: window.__cls,
          playing: vids.length,
          advanced: vids.every((x, i) => x.currentTime !== t0[i]),
          dropped: q.map((x) => x.droppedVideoFrames),
          total: q.map((x) => x.totalVideoFrames),
          H,
        };
      });
      out.push({ v, w, run, ...r });
      await ctx.close();
    }
for (const o of out) console.log(JSON.stringify(o));
await b.close();
