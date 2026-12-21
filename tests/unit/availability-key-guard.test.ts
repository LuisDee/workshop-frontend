import { describe, expect, it } from 'vitest';
import { createLinkReader } from '../../src/availability';
import { createAvailabilityHandler } from '../../src/availability/handler';
import { FakeStripe } from '../../src/stripe/fake';
import { fakeKey } from './fake-keys';
import { desired, sync, workshopWith } from './stripe-support';

const PINNED = 'acct_1Uot77PUNjop5cR2';
const workshop = workshopWith({});
const envFor = (key: string) => ({
  APP_ENV: 'preview',
  OFFLINE: 'false',
  STRIPE_SECRET_KEY: key,
  STRIPE_ACCOUNT_ID: PINNED,
});
const ask = (handle: ReturnType<typeof createAvailabilityHandler>) =>
  handle({ params: { slug: workshop.slug }, cache: { set: () => undefined } });

describe('a preview Worker and a live key', () => {
  const LIVE = fakeKey('rk_live_', 'FAKEFAKEFAKE1234');

  it('builds no reader', async () => {
    const reader = await createLinkReader({
      offline: false,
      key: LIVE,
      env: envFor(LIVE),
      workshop,
    });
    expect(reader).toBeUndefined();
  });

  it('answers refused by the mode rule with no key characters, and logs the detail', async () => {
    const lines: Record<string, unknown>[] = [];
    const handle = createAvailabilityHandler({
      findWorkshop: () => Promise.resolve(workshop),
      offline: false,
      key: LIVE,
      env: envFor(LIVE),
      log: (line) => lines.push(line),
    });
    const body = JSON.stringify(await (await ask(handle)).json());
    expect(JSON.parse(body)).toEqual({
      kind: 'unknown',
      reason: 'refused',
      rule: 'mode',
    });
    expect(body).not.toContain(LIVE.slice(0, 8));
    expect(body).not.toContain(LIVE.slice(-4));
    expect(JSON.stringify(lines)).toContain('secret-key-mode');
    expect(JSON.stringify(lines)).not.toContain(LIVE);
  });
});

describe('a key for another account', () => {
  const key = fakeKey('rk_test_', 'OTHERACCOUNTKEY1234');

  it('is refused before any link is read, and the account is asked once', async () => {
    const other = new FakeStripe('acct_SOMEONE_ELSE');
    await sync(other, desired);
    const setup = other.calls.length;
    const reader = await createLinkReader({
      offline: false,
      key,
      env: envFor(key),
      workshop,
      gateway: () => other,
    });
    await expect(reader?.listLinks()).rejects.toThrow(/acct_SOMEONE_ELSE/);
    await expect(reader?.listLinks()).rejects.toThrow(/acct_SOMEONE_ELSE/);
    const reads = other.calls.slice(setup);
    expect(reads.filter((c) => c === 'account')).toHaveLength(1);
    expect(reads.filter((c) => c === 'listLinks')).toHaveLength(0);
  });

  it('answers refused by the account rule with no key characters, and logs the detail', async () => {
    const other = new FakeStripe('acct_SOMEONE_ELSE');
    await sync(other, desired);
    const lines: Record<string, unknown>[] = [];
    const handle = createAvailabilityHandler({
      findWorkshop: () => Promise.resolve(workshop),
      offline: false,
      key,
      env: envFor(key),
      log: (line) => lines.push(line),
      makeReader: (source) =>
        createLinkReader({ ...source, gateway: () => other }),
    });
    const body = JSON.stringify(await (await ask(handle)).json());
    expect(JSON.parse(body)).toEqual({
      kind: 'unknown',
      reason: 'refused',
      rule: 'account',
    });
    expect(body).not.toContain(key.slice(0, 8));
    expect(body).not.toContain(key.slice(-4));
    expect(JSON.stringify(lines)).toContain('acct_SOMEONE_ELSE');
  });
});

describe('the pinned account with a test key', () => {
  const key = fakeKey('rk_test_', 'RIGHTACCOUNTKEY1234');

  it('reads the links', async () => {
    const mine = new FakeStripe(PINNED);
    await sync(mine, desired);
    const reader = await createLinkReader({
      offline: false,
      key,
      env: envFor(key),
      workshop,
      gateway: () => mine,
    });
    expect((await reader?.listLinks())?.length).toBeGreaterThan(0);
  });
});
