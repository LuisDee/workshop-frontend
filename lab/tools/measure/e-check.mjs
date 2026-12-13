/* eslint-disable -- throwaway measurement script, see README.md */
// Checks for E1 to E3 on WebKit device profiles and Chromium at 1440:
//  faces: share of the hosts' face band that is on screen and share covered by type, panel or buy pill
//  buy: at every 300 px of scroll, one buy link is fully on screen, not faded, and is what a tap would hit
//  overflow: horizontal overflow and text boxes outside the viewport
//  nojs: every part visible with JavaScript off
//  still: parallax layers and hero video at rest with reduced motion
// Usage: node e-check.mjs <outDir> [pages] (default e1,e2,e3). Dev server on 5199 or BASE=...
import { webkit, chromium, devices } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const out = process.argv[2];
const pages = (process.argv[3] || 'e1,e2,e3').split(',');
fs.mkdirSync(out, { recursive: true });

const phone = (name) => {
  const d = { ...devices[name.replace(/@\d+$/, '')] };
  const m = name.match(/@(\d+)$/);
  if (m) d.viewport = { ...d.viewport, height: +m[1] };
  return d;
};
const DEVS = ['iPhone 17', 'iPhone SE (3rd gen)', 'iPhone 17@600', 'desktop'];
const BAND = { y: [0.29, 0.55], x: [0.15, 0.9] };

async function seek(page, t) {
  await page.evaluate(async (t) => {
    const v = document.querySelector('.hero video');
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
        v.currentTime = t;
      });
      await new Promise((r) => setTimeout(r, 350));
      if (v.paused) break;
    }
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
  }, t);
}

const faceProbe = ([band]) => {
  const v = document.querySelector('.hero video');
  const r = v.getBoundingClientRect();
  const cs = getComputedStyle(v);
  const [px, py] = cs.objectPosition.split(' ').map((x) => parseFloat(x) / 100);
  const s = Math.max(r.width / 720, r.height / 1280);
  const fw = 720 * s,
    fh = 1280 * s;
  const fx = r.left + (r.width - fw) * px,
    fy = r.top + (r.height - fh) * py;
  let b = {
    l: fx + band.x[0] * fw,
    r: fx + band.x[1] * fw,
    t: fy + band.y[0] * fh,
    b: fy + band.y[1] * fh,
  };
  const full = (b.r - b.l) * (b.b - b.t);
  let c = { l: 0, t: 0, r: innerWidth, b: innerHeight };
  for (let a = v; a && a !== document.body; a = a.parentElement) {
    const o = getComputedStyle(a);
    if (o.overflow !== 'visible' || o.overflowX !== 'visible') {
      const q = a.getBoundingClientRect();
      c = {
        l: Math.max(c.l, q.left),
        t: Math.max(c.t, q.top),
        r: Math.min(c.r, q.right),
        b: Math.min(c.b, q.bottom),
      };
    }
  }
  const vis = {
    l: Math.max(b.l, c.l),
    r: Math.min(b.r, c.r),
    t: Math.max(b.t, c.t),
    b: Math.min(b.b, c.b),
  };
  const visArea = Math.max(0, vis.r - vis.l) * Math.max(0, vis.b - vis.t);
  const rects = [];
  const tb = document.querySelector('.titleblock');
  if (tb && tb.classList.contains('glass'))
    rects.push(tb.getBoundingClientRect());
  else {
    const g = document.createRange();
    for (const el of document.querySelectorAll(
      '.titleblock > *, .hero > h1, .hero > .hosts, .hero > .date',
    )) {
      g.selectNodeContents(el);
      rects.push(...[...g.getClientRects()].filter((x) => x.width > 1));
    }
  }
  rects.push(document.querySelector('.pill').getBoundingClientRect());
  let n = 0,
    cov = 0;
  for (let y = vis.t; y < vis.b; y += 3)
    for (let x = vis.l; x < vis.r; x += 3) {
      n++;
      if (
        rects.some(
          (q) => x >= q.left && x <= q.right && y >= q.top && y <= q.bottom,
        )
      )
        cov++;
    }
  return {
    onScreen: +(visArea / full).toFixed(3),
    covered: n ? +((cov / n) * (visArea / full)).toFixed(3) : 0,
    clearOfBand: +(
      visArea / full -
      (n ? (cov / n) * (visArea / full) : 0)
    ).toFixed(3),
  };
};

const results = [];
const bw = await webkit.launch();
const bc = await chromium.launch();
for (const pg of pages)
  for (const dev of DEVS) {
    const desk = dev === 'desktop';
    const opts = desk
      ? { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }
      : phone(dev);
    const ctx = await (desk ? bc : bw).newContext(opts);
    const page = await ctx.newPage();
    await page.goto(`${BASE}/${pg}.html`);
    await page.waitForTimeout(1500);
    const tag = `${pg}-${dev.replace(/\W+/g, '')}`;
    const faces = [];
    for (const [i, t] of [0.3, 2.0, 3.5].entries()) {
      await seek(page, t);
      if (i === 1) await page.screenshot({ path: `${out}/${tag}-hero.png` });
      faces.push(await page.evaluate(faceProbe, [BAND]));
    }
    const overflow = await page.evaluate(() => ({
      docW: document.documentElement.scrollWidth,
      vw: innerWidth,
      wide: [...document.querySelectorAll('h1,h2,p,li,a,span')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return (
            r.width > 0 &&
            (r.right > innerWidth + 1 || r.left < -1) &&
            !e.closest('.swipe, .window, .reel, .band, .pill')
          );
        })
        .map((e) => e.textContent.trim().slice(0, 30)),
    }));
    const max = await page.evaluate(
      () => document.documentElement.scrollHeight - innerHeight,
    );
    const gaps = [];
    for (let y = 0; y <= max; y += 300) {
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForTimeout(450);
      const ok = await page.evaluate(() => {
        for (const a of document.querySelectorAll('a.pill, a.bigbuy')) {
          const r = a.getBoundingClientRect();
          const cs = getComputedStyle(a);
          if (+cs.opacity < 0.5 || cs.pointerEvents === 'none') continue;
          if (
            r.left < 0 ||
            r.right > innerWidth ||
            r.top < 0 ||
            r.bottom > innerHeight
          )
            continue;
          const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + r.height / 2,
          );
          if (hit && hit.closest('a') === a && a.getAttribute('href'))
            return a.className.split(' ')[0];
        }
        return null;
      });
      if (!ok) gaps.push(y);
    }
    results.push({
      page: pg,
      dev,
      faces,
      overflow,
      scrollMax: max,
      buyGaps: gaps,
    });
    await ctx.close();
  }

// JavaScript off and reduced motion
const PARTS = [
  '.date',
  '.hero h1',
  '.hosts',
  '.cards li, .stack li',
  '.bigbuy',
  '.facts',
  '.price',
  '.intro',
  '.copy h2',
  '.contact h2',
  '.contact .mail',
  '.contact .pills a',
  'a.pill[href]',
];
const PARTS_RM = PARTS.slice(0, -1);
for (const pg of pages)
  for (const mode of ['js-off', 'reduced-motion'])
    for (const desk of [false, true]) {
      const base = desk
        ? { viewport: { width: 1440, height: 900 } }
        : devices['iPhone 17'];
      const ctx = await (desk ? bc : bw).newContext({
        ...base,
        javaScriptEnabled: mode !== 'js-off',
        reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference',
      });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/${pg}.html`);
      await page.waitForTimeout(2500);
      if (mode === 'reduced-motion') {
        await page.evaluate(() => scrollTo(0, 700));
        await page.waitForTimeout(600);
      }
      const r = await page.evaluate(
        (parts) => {
          const vis = (e) => {
            for (let a = e; a; a = a.parentElement) {
              const c = getComputedStyle(a);
              if (
                c.visibility === 'hidden' ||
                c.display === 'none' ||
                +c.opacity < 0.99
              )
                return false;
            }
            const q = e.getBoundingClientRect();
            return q.width > 0 && q.height > 0;
          };
          const missing = [];
          for (const p of parts) {
            const els = [...document.querySelectorAll(p)];
            if (!els.length || !els.every(vis)) missing.push(p);
          }
          const par = [...document.querySelectorAll('[data-par]')].map(
            (e) => getComputedStyle(e).transform,
          );
          const v = document.querySelector('.hero video');
          return {
            missing,
            parTransforms: [...new Set(par)],
            heroPaused: v.paused,
            heroTime: +v.currentTime.toFixed(2),
            buyHref: document.querySelector('a.pill').getAttribute('href'),
          };
        },
        mode === 'js-off' ? PARTS : PARTS_RM,
      );
      results.push({ page: pg, mode, desk, ...r });
      await ctx.close();
    }
await bw.close();
await bc.close();
fs.writeFileSync(`${out}/e-check.json`, JSON.stringify(results, null, 1));
for (const r of results) console.log(JSON.stringify(r));
