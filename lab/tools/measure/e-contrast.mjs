/* eslint-disable -- throwaway measurement script, see README.md */
// Text contrast on the worst frame. For each text element the script hides every glyph, takes a WebKit
// screenshot (iPhone 17 profile) while the footage plays, and reads the pixels behind
// the glyph boxes after the glass blur, tint and veil. The text colour comes from the stylesheet.
// The footage plays and the script takes 24 screenshots about 0.3 s apart, so the frames span the whole loop. Light text is judged against the 95th percentile luminance behind it, dark text against the 5th.
// Usage: node e-contrast.mjs <outFile.json> [pages]. Dev server on 5199 or BASE=...
import { webkit, devices } from 'playwright-core';
import sharp from 'sharp';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const outFile = process.argv[2];
const pages = (process.argv[3] || 'e1,e2,e3').split(',');
const DEVICE = process.env.DEVICE || 'iPhone 17';

// [selector, footage in view ('hero' | 'floor' | null), colour override (chrome type has a gradient fill)]
const ITEMS = {
  e1: [
    ['.pill', 'hero'],
    ['.titleblock .date', 'hero'],
    ['.titleblock h1', 'hero'],
    ['.titleblock .hosts', 'hero'],
    ['.cards li span', null],
    ['.band .bigbuy', null],
    ['.band .facts', null],
    ['.band .price', null],
  ],
  e2: [
    ['.pill', 'hero'],
    ['.titleblock .date', 'hero'],
    ['.titleblock h1', 'hero'],
    ['.titleblock .hosts', 'hero'],
    ['.swipe li span', 'floor'],
    ['.pill', 'floor'],
    ['.band .bigbuy', null],
    ['.band .facts', null],
    ['.band .price', null],
  ],
  e3: [
    ['.pill', 'hero'],
    ['.hero h1', null, '#7c8091'],
    ['.hero .hosts', null],
    ['.stack li span:last-child', 'floor'],
    ['.stack .n', 'floor'],
    ['.pill', 'floor'],
    ['.band .bigbuy span', null, '#7c8091'],
    ['.band .facts', null],
    ['.band .price', null],
  ],
};
const lin = (c) =>
  (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const parse = (s) => {
  if (s[0] === '#')
    return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  return s
    .match(/[\d.]+/g)
    .slice(0, 3)
    .map(Number);
};
const bw = await webkit.launch();
const results = [];
for (const pg of pages) {
  const ctx = await bw.newContext(devices[DEVICE]);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/${pg}.html`);
  await page.waitForTimeout(1500);
  await page.addStyleTag({
    content:
      '*{text-shadow:none!important} .txt-hidden, .txt-hidden *{color:transparent!important;-webkit-text-fill-color:transparent!important;background-clip:border-box!important;-webkit-background-clip:border-box!important;filter:none!important}',
  });
  for (const [sel, footage, override] of ITEMS[pg]) {
    const n = await page.evaluate(
      (s) => document.querySelectorAll(s).length,
      sel,
    );
    for (let i = 0; i < n; i++) {
      await page.evaluate(
        ([s, i]) =>
          document.querySelectorAll(s)[i].scrollIntoView({ block: 'center' }),
        [sel, i],
      );
      await page.waitForTimeout(500);
      const info = await page.evaluate(
        ([s, i]) => {
          const el = document.querySelectorAll(s)[i];
          const cs = getComputedStyle(el);
          const g = document.createRange();
          g.selectNodeContents(el);
          const rects = [...g.getClientRects()].filter(
            (r) => r.width > 2 && r.height > 2,
          );
          const L = Math.min(...rects.map((r) => r.left)),
            T = Math.min(...rects.map((r) => r.top));
          const R = Math.max(...rects.map((r) => r.right)),
            B = Math.max(...rects.map((r) => r.bottom));
          const out = {
            color: cs.color,
            size: parseFloat(cs.fontSize),
            weight: +cs.fontWeight,
            box: [L, T, R - L, B - T],
            text: el.textContent.trim().slice(0, 28),
          };
          el.classList.add('txt-hidden');
          return out;
        },
        [sel, i],
      );
      const times = footage ? Array.from({ length: 24 }, (_, k) => k) : [0];
      const vsel = footage === 'hero' ? '.hero video' : 'video[data-lazy]';
      const rows = [];
      for (const k of times) {
        if (footage) await page.waitForTimeout(200);
        const t = footage
          ? +(
              await page.evaluate(
                (s) => document.querySelector(s).currentTime,
                vsel,
              )
            ).toFixed(2)
          : 0;
        const buf = await page.screenshot({ scale: 'css' });
        const [x, y, w, h] = info.box.map((v, k) => Math.round(Math.max(0, v)));
        const W = Math.min(w, page.viewportSize().width - x),
          H = Math.min(h, page.viewportSize().height - y);
        const { data } = await sharp(buf)
          .extract({ left: x, top: y, width: W, height: H })
          .removeAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        const L = [];
        for (let p = 0; p < data.length; p += 3)
          L.push(lum(data[p], data[p + 1], data[p + 2]));
        L.sort((a, b) => a - b);
        const q = (f) => L[Math.min(L.length - 1, Math.floor(L.length * f))];
        const fg = lum(...parse(override || info.color));
        const dark = fg < 0.18 && !override;
        const bg = dark ? q(0.05) : q(0.95);
        const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
        rows.push({ t, bg: +bg.toFixed(3), ratio: +ratio.toFixed(2) });
      }
      await page.evaluate(
        ([s, i]) =>
          document.querySelectorAll(s)[i].classList.remove('txt-hidden'),
        [sel, i],
      );
      const large =
        info.size >= 24 || (info.size >= 18.66 && info.weight >= 700);
      const worst = rows.reduce((a, b) => (b.ratio < a.ratio ? b : a));
      results.push({
        page: pg,
        sel,
        text: info.text,
        size: info.size,
        need: large ? 3 : 4.5,
        worst: worst.ratio,
        at: worst.t,
        pass: worst.ratio >= (large ? 3 : 4.5),
        frames: rows.length,
        distinctTimes: new Set(rows.map((r) => r.t)).size,
      });
      console.log(JSON.stringify(results.at(-1)));
    }
  }
  await ctx.close();
}
await bw.close();
fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
