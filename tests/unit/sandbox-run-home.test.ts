import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STEPS } from '../../scripts/lib/sandbox-run/steps.mjs';

const workshop = JSON.parse(
  readFileSync(
    new URL(
      '../../src/content/workshops/beginner-heels-workshop.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as {
  title: string;
  venue: { name: string; address: string };
};

function homeCtx(body: string) {
  const page = {
    goto: () => Promise.resolve(),
    title: () => Promise.resolve(`${workshop.title} | Site`),
    getByTestId: () => ({ isVisible: () => Promise.resolve(true) }),
    frames: () => [
      { locator: () => ({ innerText: () => Promise.resolve(body) }) },
    ],
    content: () => Promise.resolve('<html></html>'),
    evaluate: (fn: () => unknown) =>
      Promise.resolve(
        String(fn).includes('innerWidth')
          ? 402
          : [{ muted: true, paused: false }],
      ),
  };
  return {
    workshop,
    site: 'https://site.test',
    launch: () =>
      Promise.resolve({
        newPage: () => Promise.resolve(page),
        close: () => Promise.resolve(),
      }),
    shot: () => Promise.resolve('shot.png'),
  };
}

const home = STEPS.find((s) => s.id === 'home');
if (home === undefined) throw new Error('no home step');
const run = (body: string) =>
  home.run(homeCtx(body) as unknown as Parameters<typeof home.run>[0]);

describe('the home step venue check', () => {
  it('passes when the venue name and address are on the page', async () => {
    const out = await run(`${workshop.venue.name}, ${workshop.venue.address}`);
    expect(out.pass).toBe(true);
  });

  it('fails when only the venue name is on the page', async () => {
    const out = await run(workshop.venue.name);
    expect(out.pass).toBe(false);
    expect(out.saw).toContain(workshop.venue.address);
  });
});
