/* eslint-disable -- throwaway measurement script, see README.md */
import { chromium } from 'playwright-core';
const b = await chromium.launch();
const F = '.film video,.scene .bg video{filter:none !important}',
  Bl = '.knock{mix-blend-mode:normal !important}',
  Sc = '.film video{transform:none !important}';
const cases = {
  nofilter_noscale: F + Sc,
  noblend_noscale: Bl + Sc,
  nofilter_noblend: F + Bl,
};
for (const [name, css] of Object.entries(cases)) {
  const ctx = await b.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await p.goto('http://127.0.0.1:5199/b.html');
  if (css) await p.addStyleTag({ content: css });
  await p.waitForTimeout(3500);
  const r = await p.evaluate(async () => {
    const H = document.documentElement.scrollHeight - innerHeight;
    const fr = [];
    let last = performance.now();
    const st = last;
    await new Promise((res) => {
      function f(t) {
        fr.push(t - last);
        last = t;
        scrollTo(0, H * Math.min(1, (t - st) / 9000));
        if (t - st < 9000) requestAnimationFrame(f);
        else res();
      }
      requestAnimationFrame(f);
    });
    fr.shift();
    return fr.length / (fr.reduce((a, b) => a + b, 0) / 1000);
  });
  console.log(name, r.toFixed(1));
  await ctx.close();
}
await b.close();
