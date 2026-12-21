import { chromium, devices } from '@playwright/test';
import { createHash } from 'node:crypto';
const origin = process.argv[2];
const size = { ...devices['iPhone 17'].viewport };
for (let run = 0; run < 4; run++) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(`${origin}/?freeze=hero-parallax:0.5`);
  await page.waitForFunction(() => window.__motion?.frozen !== undefined);
  await page.waitForSelector('[data-testid="availability"][data-read]', { state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => { const t = document.querySelector('[data-scene="hero-parallax"]'); const r = t.getBoundingClientRect(); const room = Math.max(r.height - innerHeight, 0); scrollTo(0, scrollY + r.top + room * 0.5); });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.mouse.move(0, 0);
  const info = await page.evaluate(() => {
    const h1 = document.querySelector('h1').getBoundingClientRect();
    const v = document.querySelector('video');
    const vr = v.getBoundingClientRect();
    return { sy: scrollY, h1y: h1.y, h1x: h1.x, vy: vr.y, vh: vr.height, vtf: getComputedStyle(v.parentElement).transform, vt: getComputedStyle(v).transform, rs: v.readyState, ns: v.networkState, sh: document.scrollingElement.scrollHeight, imgs: [...document.images].map((i) => i.complete).join('') };
  });
  const png = await page.screenshot({ scale: 'css', animations: 'disabled', caret: 'hide' });
  console.log(run, createHash('md5').update(png).digest('hex').slice(0, 6), JSON.stringify(info));
  await browser.close();
}
