/* eslint-disable -- throwaway measurement script, see README.md */
// Face check. For a variant, a screen (hero or scene), a phone profile and a few loop moments:
//  1. seeks the loop and takes a WebKit screenshot,
//  2. maps the loop's face band (fractions of the 720x1280 frame, measured by eye on 12 frames of
//     every loop) to screen pixels, clips it to the video box and its clipping ancestors,
//  3. reports how much of the band is on screen and which element covers it.
// Usage: node faces.mjs <outDir> <variant:b|d> <hero|scene> <arr list or -> <device list> [safe px]
// Dev server on 5199 (cd lab && npm run dev), or BASE=http://127.0.0.1:4173 for the built pages.
import { webkit, chromium, devices } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const [, , out, variant, screen, arrArg = '-', devArg, safe = '0'] =
  process.argv;
fs.mkdirSync(out, { recursive: true });

const BANDS = { hero: [0.29, 0.55], floor: [0.3, 0.58], low: [0.3, 0.58] };
const MOMENTS = {
  hero: [0.3, 2.0, 3.5],
  floor: [0.5, 2.7, 4.7],
  low: [0.5, 2.7, 4.7],
};

const phone = (name, h) => {
  const d = { ...devices[name.replace(/@\d+$/, '')] };
  const m = name.match(/@(\d+)$/);
  if (m) d.viewport = { ...d.viewport, height: +m[1] };
  return d;
};
const desktop = {
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
};

const pageFns = () => {
  const frameOf = (v) => {
    const r = v.getBoundingClientRect();
    const cs = getComputedStyle(v);
    const [px, py] = cs.objectPosition
      .split(' ')
      .map((x) => parseFloat(x) / 100);
    const W = 720,
      H = 1280;
    let sx, sy;
    if (cs.objectFit === 'cover') sx = sy = Math.max(r.width / W, r.height / H);
    else if (cs.objectFit === 'none') sx = sy = 1;
    else {
      sx = r.width / W;
      sy = r.height / H;
    }
    const fw = W * sx,
      fh = H * sy;
    return {
      x: r.left + (r.width - fw) * px,
      y: r.top + (r.height - fh) * py,
      w: fw,
      h: fh,
      box: r,
    };
  };
  const clipOf = (el) => {
    let c = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const o = getComputedStyle(a);
      if (
        a !== el &&
        (o.overflow !== 'visible' ||
          o.overflowX !== 'visible' ||
          o.overflowY !== 'visible')
      ) {
        const r = a.getBoundingClientRect();
        c = {
          left: Math.max(c.left, r.left),
          top: Math.max(c.top, r.top),
          right: Math.min(c.right, r.right),
          bottom: Math.min(c.bottom, r.bottom),
        };
      }
    }
    const r = el.getBoundingClientRect();
    return {
      left: Math.max(c.left, r.left),
      top: Math.max(c.top, r.top),
      right: Math.min(c.right, r.right),
      bottom: Math.min(c.bottom, r.bottom),
    };
  };
  const textRects = (el) => {
    const g = document.createRange();
    g.selectNodeContents(el);
    return [...g.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
  };
  const visible = (el) => {
    for (let a = el; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0)
        return false;
    }
    return true;
  };
  return { frameOf, clipOf, textRects, visible };
};

async function seek(page, sel, t) {
  await page.evaluate(
    async ([sel, t]) => {
      const v = document.querySelector(sel);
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
    },
    [sel, t],
  );
}

const results = [];
const bw = await webkit.launch();
const bc = await chromium.launch();
const arrs = arrArg === '-' ? [''] : arrArg.split(',');
const devs = devArg.split(',');

for (const dev of devs) {
  const isDesk = dev === 'desktop';
  const ctx = await (isDesk ? bc : bw).newContext(
    isDesk ? desktop : phone(dev),
  );
  for (const arr of arrs) {
    const page = await ctx.newPage();
    const q = [];
    if (arr) q.push(`arr=${arr}`);
    if (safe !== '0') q.push(`safe=${safe}`);
    if (screen === 'scene') q.push('freeze=0');
    await page.goto(
      `${BASE}/${variant}.html${q.length ? '?' + q.join('&') : ''}`,
    );
    await page.waitForTimeout(1800);
    const tag = `${variant}-${screen}${arr ? '-' + arr : ''}-${dev.replace(/\W+/g, '')}`;
    const items =
      screen === 'hero'
        ? [
            {
              loop: 'hero',
              vid:
                variant === 'b' && !isDesk
                  ? '.film video[data-col="0"]'
                  : variant === 'b'
                    ? '.film video[data-col="1"]'
                    : '.panel video',
              i: -1,
            },
          ]
        : [0, 1, 2, 3, 4, 5].map((i) => ({
            loop: i < 3 || variant === 'b' ? 'floor' : 'low',
            vid:
              variant === 'b'
                ? '.scene .bg video'
                : `.dscene .vid video:nth-child(${i < 3 ? 1 : 2})`,
            i,
          }));

    for (const it of items) {
      if (it.i >= 0) {
        await page.evaluate(async (i) => {
          document.querySelector('[data-scene]').scrollIntoView();
          await new Promise((r) => setTimeout(r, 200));
          window.__lab.tl.time(i * 3 + 1.6);
        }, it.i);
      }
      const times = it.i < 0 ? MOMENTS[it.loop] : [MOMENTS[it.loop][1]];
      for (const [mi, t] of times.entries()) {
        await seek(page, it.vid, t);
        const file = `${out}/${tag}${it.i >= 0 ? '-item' + (it.i + 1) : ''}-m${mi + 1}.png`;
        await page.screenshot({ path: file });
        const r = await page.evaluate(
          ([vidSel, band, variant, screen, isDesk, src]) => {
            const { frameOf, clipOf, textRects, visible } = new Function(
              'return (' + src + ')()',
            )();
            const v = document.querySelector(vidSel);
            const f = frameOf(v);
            const clip = clipOf(v);
            const buy = document.querySelector('.buy').getBoundingClientRect();
            const bandTop = f.y + band[0] * f.h,
              bandBot = f.y + band[1] * f.h;
            const top = Math.max(bandTop, clip.top),
              bot = Math.min(bandBot, clip.bottom);
            const onScreen = Math.max(0, bot - top) / (bandBot - bandTop);
            // elements that can cover the band
            const covers = [];
            const add = (name, rects) =>
              rects.forEach((r) =>
                covers.push({
                  name,
                  l: r.left,
                  r: r.right,
                  t: r.top,
                  b: r.bottom,
                }),
              );
            document
              .querySelectorAll('.rail, .label')
              .forEach((e) =>
                add(e.className.split(' ')[0], [e.getBoundingClientRect()]),
              );
            add('buy', isDesk ? [] : [buy]);
            if (screen === 'hero') {
              if (variant === 'd') {
                document
                  .querySelectorAll('.w i')
                  .forEach((e) =>
                    add('word ' + e.textContent, [e.getBoundingClientRect()]),
                  );
                add('meta', [
                  document.querySelector('.meta').getBoundingClientRect(),
                ]);
              } else {
                document
                  .querySelectorAll('.w1, .w3')
                  .forEach((e) => add('word ' + e.textContent, textRects(e)));
                const k = document.querySelector('.knock');
                if (k) add('HEELS block', [k.getBoundingClientRect()]);
                document
                  .querySelectorAll('.meta p')
                  .forEach((e) => add('meta', textRects(e)));
              }
            } else {
              document.querySelectorAll('.item').forEach((e) => {
                if (!visible(e)) return;
                add(
                  'item text',
                  [...e.querySelectorAll('.n, .t')].flatMap(textRects),
                );
                if (variant === 'd')
                  add('item box', [e.getBoundingClientRect()]);
              });
            }
            const hits = covers
              .map((c) => {
                const w =
                  Math.min(c.r, f.box.right, innerWidth) -
                  Math.max(c.l, f.box.left, 0);
                const h = Math.min(c.b, bot) - Math.max(c.t, top);
                return w > 2 && h > 2
                  ? { name: c.name, px: Math.round(h) }
                  : null;
              })
              .filter(Boolean);
            // clipping and overflow
            const bad = [];
            const sy = scrollY;
            scrollTo(9999, sy);
            if (scrollX > 0) bad.push('scrolls sideways');
            scrollTo(0, sy);
            const texts =
              screen === 'hero'
                ? [
                    ...document.querySelectorAll(
                      variant === 'd'
                        ? '.w i, .meta p'
                        : '.w1, .w3, .knock .w2, .meta p',
                    ),
                  ]
                : [...document.querySelectorAll('.item')]
                    .filter(visible)
                    .flatMap((e) => [...e.querySelectorAll('.t')]);
            texts.forEach((e) =>
              textRects(e).forEach((r) => {
                if (r.right > innerWidth + 1 || r.left < -1)
                  bad.push(
                    `text outside the screen: ${e.textContent.slice(0, 20)}`,
                  );
              }),
            );
            if (screen === 'scene') {
              const g = window.__lab.gsap;
              document.querySelectorAll('.item').forEach((e) => {
                if (!visible(e)) return;
                const moving = [...e.querySelectorAll('.t *')].filter(
                  (c) => Math.abs(+g.getProperty(c, 'yPercent') || 0) > 0.5,
                );
                if (moving.length)
                  bad.push(
                    `letters still moving: ${e.textContent.slice(0, 20)}`,
                  );
                const ir = e.getBoundingClientRect();
                const tr = e.querySelector('.t').getBoundingClientRect();
                if (tr.bottom > ir.bottom + 1 || tr.top < ir.top - 1)
                  bad.push('text outside its item');
                const tb = tr.bottom;
                if (tb > buy.top + 0.5 && !isDesk)
                  bad.push(
                    `text under the buy bar ${Math.round(tb)}>${Math.round(buy.top)} scrollY=${Math.round(scrollY)}`,
                  );
              });
            }
            let heelsPx = 0;
            if (screen === 'hero') {
              const h = document.querySelector(
                variant === 'd' ? '.w2 i' : '.knock .w2',
              );
              heelsPx = Math.round(parseFloat(getComputedStyle(h).fontSize));
              const st = Math.round(
                parseFloat(
                  getComputedStyle(document.querySelector('.scene .t'))
                    .fontSize,
                ),
              );
              if (heelsPx < 1.15 * st)
                bad.push(
                  `HEELS ${heelsPx}px is under 1.15 x the scene titles ${st}px`,
                );
            }
            if (screen === 'hero' && !isDesk) {
              const lastMeta = [...document.querySelectorAll('.meta p')]
                .pop()
                .getBoundingClientRect();
              if (lastMeta.bottom > buy.top) bad.push('meta under the buy bar');
              const st = document.querySelector('.strip');
              if (st && st.getBoundingClientRect().bottom > buy.top + 0.5)
                bad.push('marquee strip under the buy bar');
            }
            return {
              heelsPx,
              vh: innerHeight,
              band: [Math.round(bandTop), Math.round(bandBot)],
              onScreen: +onScreen.toFixed(2),
              hits,
              bad,
            };
          },
          [it.vid, BANDS[it.loop], variant, screen, isDesk, pageFns.toString()],
        );
        results.push({ tag, item: it.i + 1, m: mi + 1, t, ...r, file });
      }
    }
    await page.close();
  }
  await ctx.close();
}
await bw.close();
await bc.close();

let fail = 0;
for (const r of results) {
  const ok = r.onScreen >= 0.99 && !r.hits.length && !r.bad.length;
  if (!ok) fail++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${r.tag}${r.item ? ' item' + r.item : ''} m${r.m} t=${r.t} vh=${r.vh} band=${r.band} onScreen=${r.onScreen}${r.heelsPx ? ' heels=' + r.heelsPx + 'px' : ''}${r.hits.length ? ' covered by ' + r.hits.map((h) => `${h.name} (${h.px}px)`).join(', ') : ''}${r.bad.length ? ' | ' + [...new Set(r.bad)].join('; ') : ''}`,
  );
}
fs.writeFileSync(
  `${out}/results-${variant}-${screen}.json`,
  JSON.stringify(results, null, 1),
);
console.log(
  fail ? `${fail} of ${results.length} FAIL` : `all ${results.length} ok`,
);
process.exit(fail ? 1 : 0);
