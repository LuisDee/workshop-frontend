/* eslint-disable -- throwaway measurement script, see README.md */
import { chromium, webkit, devices } from 'playwright-core';
const ctxOpts = (w, dpr1) =>
  w === 390
    ? { ...devices['iPhone 17'], ...(dpr1 ? { deviceScaleFactor: 1 } : {}) }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };

const b = await chromium.launch();
for (const v of ['b', 'd'])
  for (const codec of ['av1', 'h264']) {
    const ctx = await b.newContext(ctxOpts(390, false));
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (codec === 'h264') await p.route('**/*.av1.mp4', (r) => r.abort());
    const reqs = {};
    cdp.on('Network.responseReceived', (e) => {
      reqs[e.requestId] = { url: e.response.url, status: e.response.status };
    });
    let tot = 0;
    cdp.on('Network.loadingFinished', (e) => {
      if (reqs[e.requestId]) {
        reqs[e.requestId].bytes = e.encodedDataLength;
      }
    });
    await p.goto(`http://127.0.0.1:4173/${v}.html`);
    await p.waitForTimeout(7000);
    const ok = await p.evaluate(() =>
      [...document.querySelectorAll('video')].map((x) => ({
        src: x.currentSrc.split('/').pop(),
        t: +x.currentTime.toFixed(1),
        paused: x.paused,
      })),
    );
    const list = Object.values(reqs);
    const sum = (l) => l.reduce((a, r) => a + (r.bytes || 0), 0);
    const media = list.filter((r) => /\.(mp4|jpg)$/.test(r.url));
    console.log(
      v,
      codec,
      'total KB',
      Math.round(sum(list) / 1024),
      'media KB',
      Math.round(sum(media) / 1024),
      'errors',
      list.filter((r) => r.status >= 400).length,
      media
        .map(
          (r) =>
            r.url.split('/').pop() + ':' + Math.round((r.bytes || 0) / 1024),
        )
        .join(' '),
      JSON.stringify(ok),
    );
    await ctx.close();
  }
await b.close();
