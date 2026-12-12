/* eslint-disable -- throwaway measurement script, see README.md */
import { chromium } from 'playwright-core';
const b = await chromium.launch();
for (const v of ['b', 'd'])
  for (const w of [390, 1440]) {
    const h = w === 390 ? 844 : 900;
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.goto(`http://127.0.0.1:4173/${v}.html`);
    await p.waitForTimeout(3500);
    await p.screenshot({ path: `fs/${v}-${w}-0.png` });
    let i = 1;
    for (const f of [0.097, 0.44, 0.61, 0.78]) {
      await p.goto(`http://127.0.0.1:4173/${v}.html?freeze=${f}`);
      await p.waitForTimeout(800);
      await p.evaluate(() =>
        document.querySelector('[data-scene]').scrollIntoView(),
      );
      await p.waitForTimeout(2500);
      await p.screenshot({ path: `fs/${v}-${w}-${i++}.png` });
    }
    await p.close();
  }
await b.close();
