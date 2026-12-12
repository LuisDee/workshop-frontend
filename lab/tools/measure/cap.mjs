/* eslint-disable -- throwaway measurement script, see README.md */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const b = await chromium.launch();
const meta = [];
for (const v of ['b', 'd'])
  for (const w of [390, 1440]) {
    const h = w === 390 ? 844 : 900;
    const p = await b.newPage({
      viewport: { width: w, height: h },
      deviceScaleFactor: 1,
    });
    await p.goto(`http://127.0.0.1:5199/${v}.html?freeze=0`);
    await p.waitForTimeout(2500);
    const info = await p.evaluate(async () => {
      const vids = [
        ...document.querySelectorAll('.film video, .panel video'),
      ].filter((x) => getComputedStyle(x).display !== 'none');
      vids.forEach((x) => x.pause());
      return { n: vids.length, dur: vids[0].duration };
    });
    for (let i = 0; i < 10; i++) {
      const t = ((i + 0.5) * info.dur) / 10;
      await p.evaluate(
        async ({ t }) => {
          const vids = [
            ...document.querySelectorAll('.film video, .panel video'),
          ].filter((x) => getComputedStyle(x).display !== 'none');
          await Promise.all(
            vids.map(
              (x, k) =>
                new Promise((r) => {
                  const tt = (t + (k * x.duration) / 3) % x.duration;
                  x.onseeked = () => r();
                  x.currentTime = tt;
                }),
            ),
          );
          await new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          );
        },
        { t },
      );
      const tag = `${v}-${w}-${i}`;
      await p.screenshot({ path: `meas/${tag}-A.png` });
      const rects = await p.evaluate(() => {
        const q = (sel, role, knock = false) =>
          [...document.querySelectorAll(sel)].map((e) => {
            const r = e.getBoundingClientRect();
            const cs = getComputedStyle(e);
            return {
              role,
              knock,
              x: r.x,
              y: r.y,
              w: r.width,
              h: r.height,
              color: cs.color,
              fs: parseFloat(cs.fontSize),
            };
          });
        const isB = !!document.querySelector('.knock');
        return [
          ...(isB
            ? q('.w1', 'title').concat(
                q('.w3', 'title'),
                q('.knock .w2', 'title', true),
              )
            : q('.w1 i', 'title').concat(
                q('.w2 i', 'title'),
                q('.w3 i', 'title'),
              )),
          ...q('.meta p', 'meta'),
          ...q('.buy', 'buy'),
        ];
      });
      await p.evaluate(() => {
        const s = document.createElement('style');
        s.id = 'tr';
        s.textContent =
          '.w,.w i,.meta,.meta *,.buy,.buy *{color:transparent !important;text-shadow:none !important}';
        document.head.append(s);
      });
      await p.screenshot({ path: `meas/${tag}-B.png` });
      await p.evaluate(() => {
        const s = document.createElement('style');
        s.id = 'hv';
        s.textContent = '.film,.panel,.bg,.vid{visibility:hidden !important}';
        document.head.append(s);
      });
      await p.screenshot({ path: `meas/${tag}-Dm.png` });
      await p.evaluate(() => document.getElementById('tr').remove());
      await p.screenshot({ path: `meas/${tag}-C.png` });
      await p.evaluate(() => document.getElementById('hv').remove());
      meta.push({ tag, rects });
    }
    await p.close();
  }
fs.writeFileSync('meas/meta.json', JSON.stringify(meta));
await b.close();
