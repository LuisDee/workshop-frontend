/* eslint-disable -- throwaway measurement script, see README.md */
// Filmstrips: the hero and four scroll positions of each variant, joined into one JPEG.
// Usage: node strip.mjs <outDir> [variants] (default a,b,d). Dev server on 5199 or BASE=...
// Phone = Playwright's iPhone 17 profile on WebKit at DPR 1, 1440 = Chromium at 1440x900.
// Videos are paused at fixed times so a rerun gives the same frames.
import { chromium, webkit, devices } from 'playwright-core';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const out = process.argv[2];
const variants = (process.argv[3] || 'a,b,d').split(',');
fs.mkdirSync(out, { recursive: true });

const FRAC = [0.097, 0.44, 0.61, 0.78]; // A's own timeline
const ITEMS = [0, 2, 3, 5]; // B and D: hold time of these items
const HERO_T = 2.2;

const seekAll = (page, t) =>
  page.evaluate(async (t) => {
    for (const v of document.querySelectorAll('video')) {
      const cs = getComputedStyle(v);
      const r = v.getBoundingClientRect();
      if (
        cs.display === 'none' ||
        r.bottom < 0 ||
        r.top > innerHeight ||
        cs.visibility === 'hidden' ||
        +cs.opacity === 0 ||
        (v.parentElement &&
          getComputedStyle(v.parentElement).visibility === 'hidden')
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
      const dur = v.duration || 5;
      const at = v.dataset.col
        ? (t + (Number(v.dataset.col) * dur) / 3) % dur
        : t;
      for (let k = 0; k < 3; k++) {
        v.pause();
        await new Promise((r) => {
          v.addEventListener('seeked', r, { once: true });
          v.currentTime = at;
        });
        await new Promise((r) => setTimeout(r, 300));
        if (v.paused) break;
      }
    }
  }, t);

const bw = await webkit.launch();
const bc = await chromium.launch();
for (const w of ['390', '1440']) {
  const ctx = await (w === '390' ? bw : bc).newContext(
    w === '390'
      ? { ...devices['iPhone 17'], deviceScaleFactor: 1 }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  );
  for (const v of variants) {
    const p = await ctx.newPage();
    await p.goto(`${BASE}/${v}.html`);
    await p.waitForTimeout(3200);
    const files = [];
    await seekAll(p, HERO_T);
    files.push(`${out}/${v}-${w}-0.png`);
    await p.screenshot({ path: files[0] });
    const steps = v === 'a' ? FRAC : ITEMS;
    for (const [i, s] of steps.entries()) {
      await p.goto(`${BASE}/${v}.html?freeze=${v === 'a' ? s : 0}`);
      await p.waitForTimeout(1500);
      await p.evaluate(() =>
        document.querySelector('[data-scene]').scrollIntoView(),
      );
      if (v !== 'a')
        await p.evaluate((i) => window.__lab.tl.time(i * 3 + 1.6), s);
      await p.waitForTimeout(600);
      await seekAll(p, v === 'a' ? 0 : 2.7);
      const f = `${out}/${v}-${w}-${i + 1}.png`;
      await p.screenshot({ path: f });
      files.push(f);
    }
    await p.close();
    const dest = `${out}/filmstrip-${v}-${w}.jpg`;
    execFileSync('python3', [
      '-I',
      '-c',
      `
import sys
from PIL import Image
fs=sys.argv[2:]; ims=[Image.open(f).convert('RGB') for f in fs]
h=max(i.height for i in ims); W=sum(i.width for i in ims)+6*(len(ims)-1)
S=Image.new('RGB',(W,h),(14,14,14)); x=0
for im in ims: S.paste(im,(x,0)); x+=im.width+6
S.save(sys.argv[1],quality=82)
`,
      dest,
      ...files,
    ]);
    console.log(dest);
  }
  await ctx.close();
}
await bw.close();
await bc.close();
