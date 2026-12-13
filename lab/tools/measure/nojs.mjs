/* eslint-disable -- throwaway measurement script, see README.md */
import { chromium, webkit, devices } from 'playwright-core';
const bc = await chromium.launch();
const bw = await webkit.launch();
for (const mode of ['js-off', 'reduced-motion'])
  for (const v of ['b', 'd'])
    for (const w of [390, 1440]) {
      const ctx = await (w === 390 ? bw : bc).newContext({
        ...(w === 390
          ? devices['iPhone 13']
          : { viewport: { width: 1440, height: 900 } }),
        javaScriptEnabled: mode !== 'js-off',
        reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference',
      });
      const p = await ctx.newPage();
      await p.goto(`http://127.0.0.1:4173/${v}.html`);
      await p.waitForTimeout(2500);
      if (mode === 'reduced-motion')
        await p.evaluate(() => window.scrollTo(0, 300));
      const r = await p.evaluate(() => {
        const vis = (e) => {
          const r = e.getBoundingClientRect(),
            c = getComputedStyle(e);
          return (
            r.width > 0 &&
            r.height > 0 &&
            c.visibility !== 'hidden' &&
            c.display !== 'none' &&
            +c.opacity > 0.99
          );
        };
        const q = (s) => [...document.querySelectorAll(s)];
        const items = q('.item .t');
        const title = q('.w');
        const buy = document.querySelector('a.buy[href]');
        const vids = q('video').filter(
          (x) => x.offsetParent !== null || x.getClientRects().length,
        );
        return {
          title: title.length + '/' + title.filter(vis).length + ' visible',
          items:
            items.length +
            ' (' +
            items.filter((e) => {
              let n = e;
              while (n && n !== document.body) {
                const c = getComputedStyle(n);
                if (
                  c.visibility === 'hidden' ||
                  c.display === 'none' ||
                  +c.opacity < 0.99
                )
                  return false;
                n = n.parentElement;
              }
              return true;
            }).length +
            ' visible)',
          buy: !!buy && vis(buy) && buy.getAttribute('href'),
          posterSet: vids.every((x) => x.poster),
          anyPlaying: q('video').some((x) => !x.paused),
        };
      });
      console.log(mode, v, w, JSON.stringify(r));
      if (w === 390) await p.screenshot({ path: `nojs-${mode}-${v}.png` });
      await ctx.close();
    }
await bc.close();
await bw.close();
