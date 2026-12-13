/* eslint-disable -- throwaway measurement script, see README.md */
// Filmstrips for E1 to E3: the hero, then the top of each of the next five parts, joined into one JPEG.
// Phone = Playwright's iPhone 17 profile on WebKit, shots scaled to 390 px wide, 1440 = Chromium at 1440x900. The hero loop is paused at a fixed time. The lazy floor loop plays, so its frame in a strip varies.
// Usage: node e-strip.mjs <outDir> [pages]. Dev server on 5199 (cd lab && npm run dev) or BASE=...
import { webkit, chromium, devices } from 'playwright-core';
import sharp from 'sharp';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const out = process.argv[2];
const pages = (process.argv[3] || 'e1,e2,e3').split(',');
fs.mkdirSync(out, { recursive: true });
const PARTS = [
  null,
  '.cards, .stack',
  '.band',
  '.introsec',
  '.copy',
  '.contact',
];

const seekAll = (page, t) =>
  page.evaluate(async (t) => {
    document
      .querySelectorAll('video:not([data-lazy])')
      .forEach((v) => v.pause());
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect();
      if (
        v.closest('.intro') ||
        v.dataset.lazy !== undefined ||
        r.bottom < 0 ||
        r.top > innerHeight
      )
        continue;
      v.preload = 'auto';
      v.pause();
      if (v.readyState < 1) {
        v.load();
        await new Promise((r) =>
          v.addEventListener('loadedmetadata', r, { once: true }),
        );
      }
      for (let k = 0; k < 3; k++) {
        v.pause();
        await new Promise((r) => {
          v.addEventListener('seeked', r, { once: true });
          v.currentTime = Math.min(t, (v.duration || 5) - 0.1);
        });
        await new Promise((r) => {
          v.requestVideoFrameCallback(() => r());
          setTimeout(r, 1500);
        });
        await new Promise((r) => setTimeout(r, 300));
        if (v.paused) break;
      }
    }
  }, t);

const bw = await webkit.launch();
const bc = await chromium.launch();
for (const pg of pages)
  for (const w of ['390', '1440']) {
    const ctx = await (w === '390' ? bw : bc).newContext(
      w === '390'
        ? devices['iPhone 17']
        : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    );
    const page = await ctx.newPage();
    await page.goto(`${BASE}/${pg}.html`);
    await page.waitForTimeout(1800);
    const shots = [];
    for (const [i, sel] of PARTS.entries()) {
      await page.evaluate((sel) => {
        const y = sel
          ? document
              .querySelector(
                sel.split(', ').find((s) => document.querySelector(s)),
              )
              .getBoundingClientRect().top + scrollY
          : 0;
        scrollTo(0, y);
      }, sel);
      await page.waitForTimeout(sel ? 2500 : 900);
      await seekAll(page, 0.3);
      await seekAll(page, 2.0);
      await page.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
      );
      await page.waitForTimeout(400);
      shots.push(
        w === '390'
          ? await sharp(await page.screenshot())
              .resize({ width: 390 })
              .toBuffer()
          : await page.screenshot(),
      );
    }
    const metas = await Promise.all(shots.map((s) => sharp(s).metadata()));
    const gap = 12;
    const H = Math.max(...metas.map((m) => m.height));
    const W = metas.reduce((a, m) => a + m.width + gap, -gap);
    let x = 0;
    const comps = shots.map((input, i) => {
      const c = { input, left: x, top: 0 };
      x += metas[i].width + gap;
      return c;
    });
    await sharp({
      create: { width: W, height: H, channels: 3, background: '#333' },
    })
      .composite(comps)
      .jpeg({ quality: 80 })
      .toFile(`${out}/filmstrip-${pg}-${w}.jpg`);
    await ctx.close();
  }
await bw.close();
await bc.close();
