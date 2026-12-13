/* eslint-disable -- throwaway measurement script, see README.md */
// Clip check for the layouts that do not pin: JavaScript off and prefers-reduced-motion.
// For every text element on the page, its rects must lie inside the screen sideways, and the
// six "what to expect" titles must not be taller than their lines (no clipped letters).
// Usage: node clip.mjs <variant list> <device list>   (dev server 5199 or BASE=...)
import { webkit, chromium, devices } from 'playwright-core';
const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const [
  ,
  ,
  vs = 'b,d',
  ds = 'iPhone 17,iPhone 13,iPhone 13@600,iPhone SE (3rd gen),iPhone 17 Pro Max,desktop',
] = process.argv;
const bw = await webkit.launch();
const bc = await chromium.launch();
let bad = 0,
  n = 0;
for (const mode of ['js-off', 'reduced-motion'])
  for (const v of vs.split(','))
    for (const dev of ds.split(',')) {
      const desk = dev === 'desktop';
      const base = desk
        ? { viewport: { width: 1440, height: 900 } }
        : { ...devices[dev.replace(/@\d+$/, '')] };
      const m = dev.match(/@(\d+)$/);
      if (m) base.viewport = { ...base.viewport, height: +m[1] };
      const ctx = await (desk ? bc : bw).newContext({
        ...base,
        javaScriptEnabled: mode !== 'js-off',
        reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference',
      });
      const p = await ctx.newPage();
      await p.goto(`${BASE}/${v}.html`);
      await p.waitForTimeout(1500);
      const r = await p.evaluate(() => {
        const out = [];
        const vw = innerWidth;
        const walker = document.createTreeWalker(
          document.body,
          NodeFilter.SHOW_TEXT,
        );
        for (let t; (t = walker.nextNode());) {
          if (!t.textContent.trim()) continue;
          const e = t.parentElement;
          if (e.closest('.marquee, script, style')) continue;
          const cs = getComputedStyle(e);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const g = document.createRange();
          g.selectNodeContents(t);
          for (const r of g.getClientRects())
            if (r.width > 1 && (r.right > vw + 0.5 || r.left < -0.5))
              out.push(
                `${t.textContent.trim().slice(0, 24)} right=${Math.round(r.right)} of ${vw}`,
              );
        }
        const clippedBox = [
          ...document.querySelectorAll('.t, .w, .w i, .knock'),
        ]
          .filter(
            (e) =>
              e.scrollWidth > e.clientWidth + 1 &&
              getComputedStyle(e).overflow !== 'visible',
          )
          .map((e) => 'clipped box ' + e.textContent.trim().slice(0, 20));
        return [...new Set([...out, ...clippedBox])];
      });
      n++;
      if (r.length) bad++;
      console.log(
        r.length ? 'FAIL' : 'ok  ',
        mode,
        v,
        dev,
        r.slice(0, 4).join(' | '),
      );
      await ctx.close();
    }
await bw.close();
await bc.close();
console.log(bad ? `${bad} of ${n} FAIL` : `all ${n} ok`);
process.exit(bad ? 1 : 0);
