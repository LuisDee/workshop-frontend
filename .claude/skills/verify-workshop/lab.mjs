#!/usr/bin/env node
/* global document */
// Opens each hero lab variant on every profile and reports what a visitor sees.
// Usage: node .claude/skills/verify-workshop/lab.mjs --origin http://127.0.0.1:5199 [--target desktop|phones|all] [--out evidence]
// The origin is the URL `npm run dev` prints in lab/. Vite moves to the next port when 5199 is taken.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { buildProfiles, ENGINES, TARGETS } from './profiles.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
);
const VARIANTS = ['a', 'b', 'c'];

/** @param {string} name */
const argOf = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : process.argv[at + 1];
};
const origin = new URL(argOf('origin') ?? 'http://127.0.0.1:5199').origin;
const target = argOf('target') ?? 'all';
const out = path.resolve(root, argOf('out') ?? 'evidence');
if (!TARGETS.includes(target)) {
  console.error(`--target must be one of ${TARGETS.join(', ')}`);
  process.exit(2);
}
await mkdir(out, { recursive: true });

const rows = [];
for (const profile of buildProfiles().filter(
  (p) => target === 'all' || p.group === target,
)) {
  const browser = await ENGINES[profile.engine].launch();
  for (const variant of VARIANTS) {
    const context = await browser.newContext(profile.options);
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    const row = {
      profile: profile.slug,
      variant,
      h1: '',
      h1Box: '',
      scrollWidth: 0,
      errors,
      problems: /** @type {string[]} */ ([]),
      screenshot: `lab-${variant}-${profile.slug}.png`,
    };
    try {
      await page.goto(`${origin}/${variant}.html?freeze=0.5`);
      await page.evaluate(() => document.fonts.ready);
      const heading = page.locator('h1').first();
      row.h1 = (await heading.innerText()).replace(/\s+/g, ' ').trim();
      const box = await heading.boundingBox();
      const size = page.viewportSize();
      row.h1Box = box ? JSON.stringify(box) : 'none';
      row.scrollWidth = await page.evaluate(
        () => document.documentElement.scrollWidth,
      );
      const seen = errors.length;
      await page.screenshot({
        path: path.join(out, row.screenshot),
        scale: 'css',
      });
      errors.length = seen;
      if (row.h1 === '') row.problems.push('h1 is empty');
      if (!box || !size) row.problems.push('h1 has no box');
      else if (
        box.x < 0 ||
        box.y < 0 ||
        box.x + box.width > size.width ||
        box.y + box.height > size.height
      )
        row.problems.push('h1 is not fully inside the first screen');
      if (row.scrollWidth > profile.width)
        row.problems.push(
          `scrollWidth ${String(row.scrollWidth)} > ${String(profile.width)}`,
        );
      if (errors.length)
        row.problems.push(`${String(errors.length)} console or page errors`);
    } catch (error) {
      row.problems.push(error instanceof Error ? error.message : String(error));
    }
    await context.close();
    rows.push({ ...row, pass: row.problems.length === 0 });
    console.log(
      `${row.problems.length === 0 ? 'PASS' : 'FAIL'}  ${variant}  ${profile.slug}  h1="${row.h1}"${row.problems.length ? `  ${row.problems.join('; ')}` : ''}`,
    );
  }
  await browser.close();
}
await writeFile(path.join(out, 'lab.json'), `${JSON.stringify(rows, null, 2)}\n`);
process.exit(rows.every((r) => r.pass) ? 0 : 1);
