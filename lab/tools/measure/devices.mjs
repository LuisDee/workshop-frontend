/* eslint-disable -- throwaway measurement script, see README.md */
import { webkit, devices } from 'playwright-core';
const b = await webkit.launch();
const cases = [
  ['iPhone 17', null],
  ['iPhone SE (3rd gen)', null],
  ['iPhone 17', { width: 402, height: 600 }],
];
for (const v of ['b', 'd'])
  for (const [name, vp] of cases) {
    const d = { ...devices[name] };
    if (vp) d.viewport = vp;
    const ctx = await b.newContext(d);
    const p = await ctx.newPage();
    await p.goto(`http://127.0.0.1:4173/${v}.html`);
    await p.waitForTimeout(3000);
    const r = await p.evaluate(() => {
      const m = [...document.querySelectorAll('.meta p')]
          .pop()
          .getBoundingClientRect(),
        by = document.querySelector('.buy').getBoundingClientRect(),
        h = document.querySelector('h1').getBoundingClientRect();
      return {
        vh: innerHeight,
        titleTop: Math.round(h.top),
        titleBottom: Math.round(h.bottom),
        metaBottom: Math.round(m.bottom),
        buyTop: Math.round(by.top),
        overflowX: document.documentElement.scrollWidth > innerWidth,
        playing: [...document.querySelectorAll('video')].some((x) => !x.paused),
      };
    });
    const tag = `${v}-${name.replace(/\W+/g, '')}-${vp ? vp.height : 'dev'}`;
    console.log(
      tag,
      JSON.stringify(r),
      r.metaBottom <= r.buyTop ? 'clear' : 'OVERLAP',
    );
    await p.screenshot({ path: `wk-${tag}.png` });
    await ctx.close();
  }
await b.close();
