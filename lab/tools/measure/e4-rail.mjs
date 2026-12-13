/* eslint-disable -- throwaway measurement script, see README.md */
// Usage: node e4-rail.mjs <label> <outDir>. Dev server on 5199 or BASE=...
import { webkit, chromium, devices } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const label = process.argv[2];
const out = process.argv[3];
fs.mkdirSync(out, { recursive: true });
const bw = await webkit.launch();
const bc = await chromium.launch();
const ctxFor = (desk, extra = {}) =>
  (desk ? bc : bw).newContext({
    ...(desk
      ? { viewport: { width: 1440, height: 900 } }
      : devices['iPhone 17']),
    ...extra,
  });
const measure = () => {
  const r = (e) => {
    const b = e.getBoundingClientRect();
    return {
      left: +b.left.toFixed(1),
      top: +b.top.toFixed(1),
      right: +b.right.toFixed(1),
      bottom: +b.bottom.toFixed(1),
      w: +b.width.toFixed(1),
      h: +b.height.toFixed(1),
    };
  };
  const dots = document.querySelector('.dots');
  const plate = document.querySelector('.plate');
  const d = r(dots);
  const p = r(plate);
  const shown = (e) => {
    const s = getComputedStyle(e);
    return s.visibility !== 'hidden' && +s.opacity > 0.05;
  };
  const rects = [];
  const els = [...document.querySelectorAll('.expect .item')]
    .filter(shown)
    .flatMap((i) => [i.querySelector('.t'), i.querySelector('.n')]);
  els.push(document.querySelector('.expect .label'));
  for (const el of els) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (!n.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const c of range.getClientRects())
        if (c.width > 0 && c.height > 0)
          rects.push({ l: c.left, t: c.top, r: c.right, b: c.bottom });
    }
  }
  const hit = rects.filter(
    (c) => c.l < d.right && c.r > d.left && c.t < d.bottom && c.b > d.top,
  );
  const maxTextRight = rects.length ? Math.max(...rects.map((c) => c.r)) : null;
  return {
    display: getComputedStyle(dots).display,
    dots: d,
    plate: p,
    taller: d.h > d.w,
    insidePlate:
      d.left >= p.left &&
      d.right <= p.right &&
      d.top >= p.top &&
      d.bottom <= p.bottom,
    textRects: rects.length,
    textHits: hit.length,
    maxTextRight: maxTextRight && +maxTextRight.toFixed(1),
    gapToText: maxTextRight && +(d.left - maxTextRight).toFixed(1),
    active: [...dots.querySelectorAll('i')].findIndex(
      (i) => getComputedStyle(i).backgroundColor === 'rgb(255, 255, 255)',
    ),
  };
};
for (const desk of [false, true]) {
  const dev = desk ? 'desktop' : 'iPhone 17';
  const ctx = await ctxFor(desk);
  const page = await ctx.newPage();
  for (const p of [0.1, 0.6, 0.9]) {
    await page.goto(`${BASE}/e4.html?freeze=${p}`);
    await page.waitForTimeout(1800);
    await page.evaluate(() =>
      document.querySelector('.expect').scrollIntoView(),
    );
    await page.waitForTimeout(400);
    await page.evaluate(() =>
      document.querySelectorAll('.expect video').forEach((v) => {
        v.currentTime = 3;
        v.pause();
      }),
    );
    await page.waitForTimeout(500);
    const m = await page.evaluate(measure);
    if (!desk)
      await page.screenshot({
        path: `${out}/e4-rail-${label}-${Math.round(p * 100)}.png`,
      });
    console.log(JSON.stringify({ label, dev, p, ...m }));
  }
  await ctx.close();
}
for (const mode of ['js-off', 'reduced-motion'])
  for (const desk of [false, true]) {
    const ctx = await ctxFor(desk, {
      javaScriptEnabled: mode !== 'js-off',
      reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference',
    });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/e4.html`);
    await page.waitForTimeout(2000);
    const r = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.expect .item .t')];
      const dots = document.querySelector('.dots');
      return {
        pinned: document
          .querySelector('.expect')
          .classList.contains('is-pinned'),
        tVisible: items.filter((t) => {
          const b = t.getBoundingClientRect();
          const s = getComputedStyle(t.parentElement);
          return (
            b.width > 0 &&
            b.height > 0 &&
            s.visibility !== 'hidden' &&
            +s.opacity === 1
          );
        }).length,
        dotsDisplay: getComputedStyle(dots).display,
        dotsW: dots.getBoundingClientRect().width,
      };
    });
    console.log(JSON.stringify({ label, mode, desk, ...r }));
    await ctx.close();
  }
await bw.close();
await bc.close();
