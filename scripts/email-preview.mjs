import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { devices, webkit } from '@playwright/test';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KINDS = {
  confirmation: {
    folder: '6.20',
    heading: 'Confirmation email, rendered',
    function: 'renderConfirmation',
    buyer: 'a made-up buyer (ana@example.com)',
  },
  'organiser-notice': {
    folder: '6.23',
    heading: 'Booking notice to the organisers, rendered',
    function: 'renderOrganiserNotice',
    buyer: 'a made-up buyer (the buyer address is not in the message)',
  },
};
const kind = process.argv[2] ?? 'confirmation';
if (!(kind in KINDS)) {
  console.error(`usage: email-preview.mjs [${Object.keys(KINDS).join('|')}]`);
  process.exit(2);
}
const spec = KINDS[/** @type {keyof typeof KINDS} */ (kind)];
const out = path.join(root, 'docs', 'evidence', spec.folder);
const stem = kind === 'confirmation' ? 'confirmation' : 'notice';
const AA = 4.5;

/** Contrast of every text element against the background it sits on, from computed styles. */
const measure = () => {
  /** @param {string} css */
  const parse = (css) => {
    const m = /rgba?\(([^)]+)\)/.exec(css);
    const [r = 0, g = 0, b = 0, a = 1] = (m?.[1] ?? '')
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return { r, g, b, a };
  };
  /** @param {{ r: number; g: number; b: number }} c */
  const luminance = ({ r, g, b }) => {
    const lin = (/** @type {number} */ v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  /** @param {Element} el */
  const backdrop = (el) => {
    for (let node = el; node.parentElement; node = node.parentElement) {
      const c = parse(getComputedStyle(node).backgroundColor);
      if (c.a > 0) return c;
    }
    return parse(getComputedStyle(document.body).backgroundColor);
  };
  const rows = [];
  for (const el of document.querySelectorAll('h1, p, td, a, div')) {
    const own = [...el.childNodes].some(
      (n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '',
    );
    if (!own) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none') continue;
    const fg = luminance(parse(style.color));
    const bg = luminance(backdrop(el));
    const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    rows.push({
      text: el.textContent.trim().slice(0, 28),
      ratio: Math.round(ratio * 100) / 100,
    });
  }
  const card = document.querySelector('.card')?.getBoundingClientRect();
  const viewport = document.documentElement.clientWidth;
  const limit = Math.min(card?.right ?? viewport, viewport);
  const all = [...document.querySelectorAll('.card, .card *')];
  const outside = all.filter((el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.right > limit + 1;
  });
  const wide = all.filter(
    (el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0,
  );
  return {
    rows,
    pageOverflow:
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
    outside: outside.map((el) => el.tagName.toLowerCase()),
    wideElements: [...new Set(wide.map((el) => el.tagName.toLowerCase()))],
    cardBackground: getComputedStyle(
      document.querySelector('.card') ?? document.body,
    ).backgroundColor,
  };
};

const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});
let failed = false;
const report = [];
try {
  /** @type {typeof import('../src/email/render')} */
  const render = await server.ssrLoadModule('/src/email/render.ts');
  /** @type {typeof import('../tests/unit/support/record')} */
  const record = await server.ssrLoadModule('/tests/unit/support/record.ts');
  /** @type {typeof import('../tests/unit/support/email')} */
  const support = await server.ssrLoadModule('/tests/unit/support/email.ts');
  const event = record.sessionEvent({
    workshop: support.WORKSHOP.stripeLookupKey,
    name: 'Ana Example',
    email: 'ana@example.com',
    instagram: '@ana.example',
    amount: support.WORKSHOP.price,
  });
  const payment = record.rowOf(event);
  if (payment.kind !== 'payment')
    throw new Error('the made-up row is not a payment');
  const { html } =
    kind === 'confirmation'
      ? render.renderConfirmation({
          workshop: support.WORKSHOP,
          site: support.SITE,
          payment,
        })
      : render.renderOrganiserNotice({
          workshop: support.WORKSHOP,
          payment,
          bookingNumber: 12,
          placesTaken: 11,
        });
  await mkdir(out, { recursive: true });
  const htmlFile = path.join(out, `${stem}.html`);
  await writeFile(htmlFile, html);

  const browser = await webkit.launch();
  try {
    const phone = devices['iPhone 17'];
    const desktop = devices['Desktop Safari'];
    const profiles = [
      { name: 'phone', options: phone },
      { name: 'desktop', options: desktop },
    ];
    for (const { name, options } of profiles) {
      for (const scheme of /** @type {const} */ (['light', 'dark'])) {
        const context = await browser.newContext({
          ...options,
          colorScheme: scheme,
        });
        const page = await context.newPage();
        await page.goto(`file://${htmlFile}`);
        await page.emulateMedia({ colorScheme: scheme });
        const file = path.join(out, `${stem}-${name}-${scheme}.png`);
        await page.screenshot({ path: file, fullPage: true });
        const result = await page.evaluate(measure);
        const worst = result.rows.reduce((a, b) => (b.ratio < a.ratio ? b : a));
        const size = (await stat(file)).size;
        const viewport = options.viewport;
        report.push({
          name,
          scheme,
          file: path.relative(root, file),
          bytes: size,
          viewport: `${String(viewport.width)} wide`,
          texts: result.rows.length,
          worst,
          pageOverflow: result.pageOverflow,
          outside: result.outside,
          wideElements: result.wideElements,
          cardBackground: result.cardBackground,
        });
        if (
          worst.ratio < AA ||
          result.pageOverflow ||
          result.outside.length > 0
        ) {
          failed = true;
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  const lines = [
    `# ${spec.heading}`,
    '',
    `Made by \`node scripts/email-preview.mjs ${kind}\` from the real \`${spec.function}\` output for ${spec.buyer}. WebKit, device descriptors from Playwright (\`iPhone 17\`, \`Desktop Safari\`). There are no images in the message, so no images-off variant exists.`,
    '',
    `Contrast is computed from each text element's computed colour against the nearest painted background. WCAG AA for body text is ${String(AA)}. The page overflows when \`scrollWidth > clientWidth\`. An element sticks out when its box ends to the right of the card or the viewport. A box wider than its own content area (\`scrollWidth > clientWidth\`) is listed as a note and does not fail the run.`,
    '',
    '| File | Width | Bytes | Text elements | Lowest contrast | Card background | Page overflow | Sticks out of the card | Wider than own box (note) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...report.map(
      (r) =>
        `| ${path.basename(r.file)} | ${r.viewport} | ${String(r.bytes)} | ${String(r.texts)} | ${String(r.worst.ratio)} ("${r.worst.text}") | ${r.cardBackground} | ${r.pageOverflow ? 'yes' : 'no'} | ${r.outside.length === 0 ? 'none' : r.outside.join(', ')} | ${r.wideElements.length === 0 ? 'none' : r.wideElements.join(', ')} |`,
    ),
    '',
    `\`${stem}.html\` is the message the screenshots show.`,
    '',
  ];
  await writeFile(path.join(out, 'index.md'), lines.join('\n'));
  for (const r of report) {
    console.log(
      `${r.file}  ${String(r.bytes)} bytes  ${r.viewport}  lowest contrast ${String(r.worst.ratio)}  card ${r.cardBackground}  page overflow ${String(r.pageOverflow)}  outside card ${r.outside.join(',') || 'none'}  wider than own box ${r.wideElements.join(',') || 'none'}`,
    );
  }
} catch (error) {
  failed = true;
  console.error(
    `email-preview failed: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  await server.close();
}
process.exit(failed ? 1 : 0);
