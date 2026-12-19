// The availability endpoint reads STRIPE_SECRET_KEY at run time. It must
// refuse what the build guard refuses: a key of the wrong mode and a key of
// another account.
import { describe, expect, it } from 'vitest';
import { createLinkReader } from '../../src/availability';
import { createAvailabilityHandler } from '../../src/availability/handler';
import { FakeStripe } from '../../src/stripe/fake';
import { fakeKey } from './fake-keys';
import { desired, sync, workshopWith } from './stripe-support';

const PINNED = 'acct_1UlmcvDGJ9tJxXeB';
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

  it('answers unknown, says why, and never shows the key', async () => {
    const handle = createAvailabilityHandler({
      findWorkshop: () => Promise.resolve(workshop),
      offline: false,
      key: LIVE,
      env: envFor(LIVE),
      log: () => undefined,
    });
    const body = JSON.stringify(await (await ask(handle)).json());
    expect(body).toContain('"kind":"unknown"');
    expect(body).toContain('secret-key-mode');
    expect(body).not.toContain(LIVE);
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

  it('answers unknown with the reason through the handler', async () => {
    const other = new FakeStripe('acct_SOMEONE_ELSE');
    await sync(other, desired);
    const handle = createAvailabilityHandler({
      findWorkshop: () => Promise.resolve(workshop),
      offline: false,
      key,
      env: envFor(key),
      log: () => undefined,
      makeReader: (source) =>
        createLinkReader({ ...source, gateway: () => other }),
    });
    const body = JSON.stringify(await (await ask(handle)).json());
    expect(body).toContain('"kind":"unknown"');
    expect(body).toContain('acct_SOMEONE_ELSE');
    expect(body).not.toContain(key);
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
