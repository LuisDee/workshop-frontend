/* eslint-disable -- throwaway measurement script, see README.md */
import { chromium, webkit, devices } from 'playwright-core';
const ctxOpts = (w, dpr1) =>
  w === 390
    ? { ...devices['iPhone 17'], ...(dpr1 ? { deviceScaleFactor: 1 } : {}) }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };

const bc = await chromium.launch();
const bw = await webkit.launch();
for (const v of ['b'])
  for (const w of [390]) {
    const ctxS = await (w === 390 ? bw : bc).newContext(ctxOpts(w, true));
    const p = await ctxS.newPage();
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
await bc.close();
await bw.close();
