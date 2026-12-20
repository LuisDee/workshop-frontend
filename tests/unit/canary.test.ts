import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  runCanary,
  type CheckoutObservation,
  type TextResponse,
} from '../../src/canary/canary';
import { workshopSchema } from '../../src/lib/content-schema';
import { formatPrice } from '../../src/lib/price';
import { inactiveMessage } from '../../src/stripe/desired';

const root = path.resolve(import.meta.dirname, '../..');
const workshop = workshopSchema.parse(
  JSON.parse(
    readFileSync(
      path.join(root, 'src/content/workshops/beginner-heels-workshop.json'),
    ).toString(),
  ),
);
const afterEarly = new Date(
  (workshop.earlyBird?.deadline.epoch ?? 0) * 1000 + 1000,
);
const standard = formatPrice(workshop.price, workshop.currency);
const early = formatPrice(workshop.earlyBird?.price ?? 0, workshop.currency);
const LINK = 'https://buy.stripe.com/test_abc';

interface World {
  page: TextResponse | 'hang';
  checkout: CheckoutObservation | 'hang';
  availability: TextResponse;
  thanks: TextResponse;
  record: TextResponse | 'hang';
}

const pageWith = (href: string) =>
  `<html><a class="x" data-testid="buy-link" href="${href}">Buy</a></html>`;

const recordAnswer = (changes: Record<string, unknown>) =>
  JSON.stringify({
    state: 'ok',
    serverNow: 1_800_000_000,
    lastRunAt: 1_799_999_000,
    ageSeconds: 1000,
    stripePlaces: 4,
    recordPlaces: 4,
    unhealed: 0,
    complete: true,
    ...changes,
  });

function green(): World {
  return {
    page: { status: 200, text: pageWith(LINK) },
    checkout: {
      status: 200,
      finalUrl: LINK,
      bodyText: `${workshop.title}\n${standard}`,
    },
    availability: {
      status: 200,
      text: JSON.stringify({
        kind: 'known',
        limit: workshop.capacity,
        count: 3,
      }),
    },
    thanks: { status: 200, text: `<h1>Thank you</h1>${workshop.title}` },
    record: { status: 200, text: recordAnswer({}) },
  };
}

const never = () => new Promise<never>(() => undefined);

function run(world: World, now = afterEarly) {
  return runCanary({
    siteUrl: 'https://site.example/',
    workshop,
    now,
    timeoutMs: 20,
    checkoutTimeoutMs: 20,
    fetch: (url) => {
      if (url.includes('/api/availability/')) {
        return Promise.resolve(world.availability);
      }
      if (url.endsWith('/thanks/')) return Promise.resolve(world.thanks);
      if (url.endsWith('/api/record/status')) {
        return world.record === 'hang'
          ? never()
          : Promise.resolve(world.record);
      }
      return world.page === 'hang' ? never() : Promise.resolve(world.page);
    },
    readCheckout: () =>
      world.checkout === 'hang' ? never() : Promise.resolve(world.checkout),
  });
}

const names = (lines: readonly string[], word: string) =>
  lines.some((line) => line.startsWith(`${word}:`));

describe('canary', () => {
  test('a healthy site passes', async () => {
    expect(await run(green())).toEqual([]);
  });

  test('a deactivated link fails the checkout check', async () => {
    const world = green();
    world.checkout = {
      status: 200,
      finalUrl: LINK,
      bodyText: inactiveMessage(workshop),
    };
    const lines = await run(world);
    expect(names(lines, 'checkout')).toBe(true);
    expect(lines.join('\n')).toContain('inactive');
  });

  test('another amount fails the checkout check and names both prices', async () => {
    const world = green();
    world.checkout = {
      status: 200,
      finalUrl: LINK,
      bodyText: `${workshop.title} ${formatPrice(workshop.price + 100, workshop.currency)}`,
    };
    const lines = await run(world);
    expect(names(lines, 'checkout')).toBe(true);
    expect(lines.join('\n')).toContain(standard);
  });

  test('before the cut-off the early price is also accepted', async () => {
    const world = green();
    world.checkout = {
      status: 200,
      finalUrl: LINK,
      bodyText: `${workshop.title} ${early}`,
    };
    const before = new Date(
      (workshop.earlyBird?.deadline.epoch ?? 0) * 1000 - 1000,
    );
    expect(await run(world, before)).toEqual([]);
    expect(names(await run(world, afterEarly), 'checkout')).toBe(true);
  });

  test('a 500 from the page fails the page check', async () => {
    const world = green();
    world.page = { status: 500, text: 'boom' };
    expect(names(await run(world), 'page')).toBe(true);
  });

  test('a hung page fails instead of hanging, and the other checks still run', async () => {
    const world = green();
    world.page = 'hang';
    world.thanks = { status: 404, text: '' };
    const lines = await run(world);
    expect(names(lines, 'page')).toBe(true);
    expect(names(lines, 'thanks')).toBe(true);
  });

  test('a hung checkout fails the checkout check', async () => {
    const world = green();
    world.checkout = 'hang';
    expect(names(await run(world), 'checkout')).toBe(true);
  });

  test('a checkout page that is not 200 fails', async () => {
    const world = green();
    world.checkout = { status: 403, finalUrl: LINK, bodyText: 'AccessDenied' };
    expect(names(await run(world), 'checkout')).toBe(true);
  });

  test('a checkout that ends off stripe.com fails even with the right text', async () => {
    const world = green();
    world.checkout = {
      status: 200,
      finalUrl: 'https://stripe.com.example.net/pay',
      bodyText: `${workshop.title}\n${standard}`,
    };
    expect(names(await run(world), 'checkout')).toBe(true);
  });

  test('a buy link that is not a Stripe address fails and skips checkout', async () => {
    const world = green();
    world.page = { status: 200, text: pageWith('#motion-sample') };
    const lines = await run(world);
    expect(names(lines, 'buy link')).toBe(true);
    expect(names(lines, 'checkout')).toBe(false);
  });

  test('a page with no buy link fails', async () => {
    const world = green();
    world.page = { status: 200, text: '<html></html>' };
    expect(names(await run(world), 'buy link')).toBe(true);
  });

  test('availability unknown fails and says the server cannot read Stripe', async () => {
    const world = green();
    world.availability = { status: 200, text: '{"kind":"unknown"}' };
    const lines = await run(world);
    expect(names(lines, 'availability')).toBe(true);
    expect(lines.join('\n')).toContain('cannot read Stripe');
  });

  test('availability that is not JSON fails', async () => {
    const world = green();
    world.availability = { status: 200, text: '<html>' };
    expect(names(await run(world), 'availability')).toBe(true);
  });

  test('availability 500 fails', async () => {
    const world = green();
    world.availability = { status: 500, text: '' };
    expect(names(await run(world), 'availability')).toBe(true);
  });

  test('a thanks page that is 404 fails', async () => {
    const world = green();
    world.thanks = { status: 404, text: '' };
    expect(names(await run(world), 'thanks')).toBe(true);
  });

  test('a thanks page without the title fails', async () => {
    const world = green();
    world.thanks = { status: 200, text: 'hello' };
    expect(names(await run(world), 'thanks')).toBe(true);
  });
});

describe('canary and the payment record', () => {
  test('is red when the record never ran, and says so', async () => {
    const world = green();
    world.record = {
      status: 200,
      text: recordAnswer({
        state: 'never_ran',
        lastRunAt: null,
        ageSeconds: null,
        stripePlaces: null,
        recordPlaces: null,
        unhealed: null,
        complete: null,
      }),
    };
    const lines = await run(world);
    expect(names(lines, 'record')).toBe(true);
    expect(lines.join('\n')).toContain('never_ran');
  });

  test('is red when the last run is stale, and says how old it is', async () => {
    const world = green();
    world.record = {
      status: 200,
      text: recordAnswer({ state: 'stale', ageSeconds: 9000 }),
    };
    const lines = await run(world);
    expect(names(lines, 'record')).toBe(true);
    expect(lines.join('\n')).toContain('stale');
    expect(lines.join('\n')).toContain('9000 s');
  });

  test('is red on drift, and names the counts and nothing personal', async () => {
    const world = green();
    world.record = {
      status: 200,
      text: recordAnswer({
        state: 'drift',
        stripePlaces: 5,
        recordPlaces: 4,
        unhealed: 2,
        complete: false,
      }),
    };
    const lines = await run(world);
    const record = lines.filter((line) => line.startsWith('record:'));
    expect(record).toHaveLength(1);
    expect(record[0]).toContain('drift');
    expect(record[0]).toContain('5 places in Stripe');
    expect(record[0]).toContain('4 in the record');
    expect(record[0]).toContain('2 not healed');
  });

  test('is red when the route is unreachable or hangs, and the other checks still run', async () => {
    const world = green();
    world.record = 'hang';
    world.thanks = { status: 404, text: '' };
    const lines = await run(world);
    expect(names(lines, 'record')).toBe(true);
    expect(names(lines, 'thanks')).toBe(true);
  });

  test('is red on a 500 from the route', async () => {
    const world = green();
    world.record = { status: 500, text: '{"state":"unreadable"}' };
    expect(names(await run(world), 'record')).toBe(true);
  });

  test('reads a status answer that carries the email counts, and one from before they existed', async () => {
    for (const changes of [
      { emailsPending: 4, emailsFailed: 1 },
      { emailsPending: null, emailsFailed: null },
      {},
    ]) {
      const world = green();
      world.record = { status: 200, text: recordAnswer(changes) };
      expect(await run(world)).toEqual([]);
    }
  });

  test('stays green when emails are stuck, because the state is about the record', async () => {
    const world = green();
    world.record = {
      status: 200,
      text: recordAnswer({ emailsPending: 9, emailsFailed: 9 }),
    };
    expect(await run(world)).toEqual([]);
  });

  test('is red when the answer is not a status', async () => {
    for (const text of ['<html>', '{}', '{"state":"fine"}', 'null']) {
      const world = green();
      world.record = { status: 200, text };
      expect(names(await run(world), 'record')).toBe(true);
    }
  });

  test('still runs when an earlier check failed', async () => {
    const world = green();
    world.page = { status: 500, text: 'boom' };
    world.record = { status: 200, text: recordAnswer({ state: 'stale' }) };
    const lines = await run(world);
    expect(names(lines, 'page')).toBe(true);
    expect(names(lines, 'record')).toBe(true);
  });
});

describe('canary workflow', () => {
  const yaml = readFileSync(
    path.join(root, '.github/workflows/canary.yml'),
  ).toString();

  test('runs on a schedule and can be started by hand', () => {
    expect(yaml).toMatch(/schedule:\s*\n\s*- cron: /);
    expect(yaml).toContain('workflow_dispatch:');
  });

  test('can open issues and nothing more', () => {
    expect(yaml).toContain('issues: write');
    expect(yaml).toContain('contents: read');
  });

  test('fails loudly when the address variable is empty', () => {
    expect(yaml).toMatch(/if: env\.CANARY_URL == ''\n\s+run: \|[\s\S]*?exit 1/);
    expect(yaml).toContain('vars.CANARY_URL');
  });
});
