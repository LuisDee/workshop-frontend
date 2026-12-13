/* eslint-disable -- throwaway measurement script, see README.md */
// E4 What to expect: the six steps at fixed progress on four profiles, the plain list with JavaScript off and with reduced motion,
// and contrast of the step text on the worst frame (glyphs hidden, 95th percentile luminance behind them).
// Usage: node e4-scene.mjs <outDir>. Dev server on 5199 or BASE=...
import { webkit, chromium, devices } from 'playwright-core';
import sharp from 'sharp';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const phone = (name) => {
  const d = { ...devices[name.replace(/@\d+$/, '')] };
  const m = name.match(/@(\d+)$/);
  if (m) d.viewport = { ...d.viewport, height: +m[1] };
  return d;
};
const DEVS = ['iPhone 17', 'iPhone SE (3rd gen)', 'iPhone 17@600', 'desktop'];
const lum = (r, g, b) => {
  const f = (c) =>
    (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const bw = await webkit.launch();
const bc = await chromium.launch();
const FROM = 'steps at progress';
for (const dev of DEVS) {
  const desk = dev === 'desktop';
  const ctx = await (desk ? bc : bw).newContext(
    desk ? { viewport: { width: 1440, height: 900 } } : phone(dev),
  );
  const page = await ctx.newPage();
  const res = [];
  for (let i = 0; i < 6; i++) {
    const p = (i * 3 + 1.2) / 17.3;
    await page.goto(`${BASE}/e4.html?freeze=${p.toFixed(4)}`);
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
    const info = await page.evaluate(() => {
      const vis = [...document.querySelectorAll('.expect .item')].filter(
        (e) =>
          getComputedStyle(e).visibility !== 'hidden' &&
          +getComputedStyle(e).opacity > 0.5,
      );
      const plate = document.querySelector('.plate').getBoundingClientRect();
      const t = vis[0]?.querySelector('.t');
      const r = t?.getBoundingClientRect();
      return {
        visible: vis.length,
        plate: [plate.top, plate.bottom, plate.left, plate.right],
        text: r && [r.top, r.bottom, r.left, r.right],
        vw: innerWidth,
        vh: innerHeight,
      };
    });
    const inside =
      info.text &&
      info.text[0] >= info.plate[0] &&
      info.text[1] <= info.plate[1] &&
      info.text[2] >= info.plate[2] - 1 &&
      info.text[3] <= info.plate[3] + 1;
    await page.screenshot({
      path: `${out}/step-${dev.replace(/\W/g, '')}-${i + 1}.png`,
    });
    await page.addStyleTag({
      content:
        '.expect .t,.expect .n,.expect .label,.expect .t *{color:transparent!important;-webkit-text-fill-color:transparent!important;background:none!important}',
    });
    const { data, info: im } = await sharp(await page.screenshot())
      .raw()
      .toBuffer({ resolveWithObject: true });
    let ls = [];
    if (info.text) {
      const [t, b, l, r] = info.text.map((x) => Math.max(0, Math.round(x)));
      for (let y = t; y < Math.min(b, im.height); y += 2)
        for (let x = l; x < Math.min(r, im.width); x += 2) {
          const o = (y * im.width + x) * im.channels;
          ls.push(lum(data[o], data[o + 1], data[o + 2]));
        }
    }
    ls.sort((a, b) => a - b);
    const p95 = ls[Math.floor(ls.length * 0.95)] ?? 0;
    // text is light: solid white
    const txt = lum(255, 255, 255);
    res.push({
      step: i + 1,
      visible: info.visible,
      inside,
      contrast: +((txt + 0.05) / (p95 + 0.05)).toFixed(2),
    });
  }
  console.log(JSON.stringify({ dev, res }));
  await ctx.close();
}
for (const mode of ['js-off', 'reduced-motion'])
  for (const desk of [false, true]) {
    const ctx = await (desk ? bc : bw).newContext({
      ...(desk
        ? { viewport: { width: 1440, height: 900 } }
        : devices['iPhone 17']),
      javaScriptEnabled: mode !== 'js-off',
      reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference',
    });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/e4.html`);
    await page.waitForTimeout(2000);
    const r = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.expect .item')];
      return {
        count: items.length,
        shown: items.filter((e) => {
          const b = e.querySelector('.t').getBoundingClientRect();
          const s = getComputedStyle(e);
          return (
            b.width > 0 &&
            b.height > 0 &&
            s.visibility !== 'hidden' &&
            +s.opacity === 1 &&
            b.right <= innerWidth + 1
          );
        }).length,
        pinned: document
          .querySelector('.expect')
          .classList.contains('is-pinned'),
        label: document.querySelector('.expect .label').textContent,
      };
    });
    await page.locator('.expect').scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${out}/list-${mode}-${desk ? 'desk' : 'phone'}.png`,
    });
    console.log(JSON.stringify({ mode, desk, ...r }));
    await ctx.close();
  }
await bw.close();
await bc.close();
