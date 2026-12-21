import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import { createRealGateway, type StripeClient } from '../../src/stripe/real';
import { BEFORE, siteFileWith, workshopInput } from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'link-workshops-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const siteFile = siteFileWith({
  sandboxUrl: 'https://sandbox.workers.example',
});
const key = ['rk', 'test', 'LINKLINKLINK1234567890'].join('_');
const env = { STRIPE_SECRET_KEY: key };

async function cli(argv: string[], fake: FakeStripe) {
  const lines: string[] = [];
  const result = await run({
    argv,
    env,
    workshopsDir,
    siteFile,
    now: BEFORE,
    createGateway: () => fake,
    out: (line) => lines.push(line),
  });
  return { text: lines.join('\n'), ...result };
}

const linkOn = () => {
  const fake = new FakeStripe();
  fake.state.linkSetting.value = 'on';
  return fake;
};

const DRIFT_LINE =
  'payment_method_configuration pmc_default link.display_preference file=off stripe=on';

describe('stripe:verify and Link at Checkout', () => {
  it('reports drift when Link is on', async () => {
    const fake = await linkOnAfterSync();
    const found = await cli(['--check'], fake);
    expect(found.text).toContain(DRIFT_LINE);
    expect(found.drifted).toBe(1);
    expect(found.writeCalls).toBe(0);
    expect(fake.state.linkSetting.value).toBe('on');
  });

  it('reports nothing about Link when it is off', async () => {
    const fake = await linkOnAfterSync();
    fake.state.linkSetting.value = 'off';
    const found = await cli(['--check'], fake);
    expect(found.text).not.toContain('link.display_preference');
    expect(found.drifted).toBe(0);
    expect(found.text).toMatch(/\nin sync$/);
  });

  it('says plainly that Link was not checked when the key cannot read it, and goes on', async () => {
    const fake = await linkOnAfterSync();
    fake.linkReadDenied = true;
    const found = await cli(['--check'], fake);
    expect(found.text).toContain('payment_method_configurations_read');
    expect(found.text).toContain('payment_method_configurations_write');
    expect(found.text).toContain('NOT checked');
    expect(found.text).toContain('workshop beginner-heels-workshop');
    expect(found.text).not.toContain('link: off');
    expect(found.text).not.toMatch(/\nin sync$/);
    expect(found.text).toContain('in sync (link setting not checked)');
    expect(found.drifted).toBe(0);
  });
});

describe('stripe:sync and Link at Checkout', () => {
  it('a dry run names the change and writes nothing for it', async () => {
    const fake = linkOn();
    const dry = await cli([], fake);
    expect(dry.text).toContain(
      '~ payment method configuration pmc_default link.display_preference on -> off',
    );
    expect(fake.state.linkSetting.value).toBe('on');
    expect(dry.writeCalls).toBe(0);
  });

  it('apply switches Link off with one write, and the second run changes nothing', async () => {
    const fake = await linkOnAfterSync();
    const first = await cli(['--apply'], fake);
    expect(first.text).toContain('applied switchLinkOff pmc_default');
    expect(first.writeCalls).toBe(1);
    expect(fake.state.linkSetting.value).toBe('off');
    const second = await cli(['--apply'], fake);
    expect(second.writeCalls).toBe(0);
    expect(second.text).not.toContain('switchLinkOff');
  });

  it('leaves Card, Apple Pay, Google Pay and Cash App as they were', async () => {
    const fake = await linkOnAfterSync();
    const before = { ...fake.state.linkSetting.others };
    await cli(['--apply'], fake);
    expect(fake.state.linkSetting.others).toEqual(before);
  });

  it('says plainly that Link was not checked when the key cannot read it, and goes on', async () => {
    const fake = linkOn();
    fake.linkReadDenied = true;
    const applied = await cli(['--apply'], fake);
    expect(applied.text).toContain('payment_method_configurations_read');
    expect(applied.text).toContain('NOT checked');
    expect(applied.text).toContain('buy link standard: https://buy.stripe.com');
    expect(applied.text).not.toContain('link: off');
    expect(fake.state.linkSetting.value).toBe('on');
  });

  it('says plainly that Link is still on when the key can read but not write, and exits nonzero', async () => {
    const fake = linkOn();
    fake.linkWriteDenied = true;
    const applied = await cli(['--apply'], fake);
    expect(applied.text).toContain('link is still ON');
    expect(applied.text).toContain('payment_method_configurations_write');
    expect(applied.text).not.toContain('NOT checked');
    expect(applied.text).not.toContain('link: off');
    expect(applied.text).not.toContain('applied switchLinkOff');
    expect(applied.text).toContain('buy link standard: https://buy.stripe.com');
    expect(fake.state.linkSetting.value).toBe('on');
    expect(applied.drifted).toBe(1);
  });

  it('a dry run with a key that cannot write still exits clean', async () => {
    const fake = linkOn();
    fake.linkWriteDenied = true;
    const dry = await cli([], fake);
    expect(dry.text).not.toContain('link is still ON');
    expect(dry.drifted).toBe(0);
  });
});

async function linkOnAfterSync() {
  const fake = new FakeStripe();
  await cli(['--apply'], fake);
  fake.state.linkSetting.value = 'on';
  return fake;
}

const method = (preference: string, value = preference) => ({
  available: true,
  display_preference: { overridable: null, preference, value },
});

function config(
  link: 'on' | 'off',
  extra: Record<string, unknown> = {},
  id = 'pmc_1',
) {
  return {
    id,
    is_default: true,
    application: null,
    card: method('on'),
    apple_pay: method('on'),
    google_pay: method('on'),
    cashapp: method('on'),
    klarna: method('off'),
    link: method(link),
    ...extra,
  };
}

function stubClient(
  listed: unknown[],
  updated: (params: unknown) => unknown = () => config('off'),
) {
  const updates: unknown[][] = [];
  const client = {
    paymentMethodConfigurations: {
      list: () => ({ autoPagingToArray: () => Promise.resolve(listed) }),
      update: (...args: unknown[]) => {
        updates.push(args);
        return Promise.resolve(updated(args[1]));
      },
    },
  } as unknown as StripeClient;
  return { updates, gateway: createRealGateway(key, client) };
}

async function presentState(gateway: ReturnType<typeof createRealGateway>) {
  const state = await gateway.getLinkAtCheckout();
  if (state.kind !== 'present') throw new Error('expected a configuration');
  return state;
}

describe('the real gateway and the default payment method configuration', () => {
  it('reads the default configuration and every other method', async () => {
    const { gateway } = stubClient(
      [config('on', {}, 'pmc_other_app'), config('on')].map((c, i) =>
        i === 0 ? { ...c, application: 'ca_1' } : c,
      ),
    );
    expect(await gateway.getLinkAtCheckout()).toEqual({
      kind: 'present',
      configId: 'pmc_1',
      value: 'on',
      others: {
        card: 'on',
        apple_pay: 'on',
        google_pay: 'on',
        cashapp: 'on',
        klarna: 'off',
      },
    });
  });

  it('reads the effective value, not the account preference', async () => {
    const { gateway } = stubClient([
      config('off', { link: method('off', 'on') }),
    ]);
    expect(await gateway.getLinkAtCheckout()).toMatchObject({ value: 'on' });
  });

  it('reports no Link when the configuration has none', async () => {
    const { gateway } = stubClient([config('on', { link: undefined })]);
    expect(await gateway.getLinkAtCheckout()).toEqual({ kind: 'none' });
  });

  it('refuses two default configurations, and none', async () => {
    const two = stubClient([config('on', {}, 'a'), config('on', {}, 'b')]);
    await expect(two.gateway.getLinkAtCheckout()).rejects.toThrow(
      'expected one default payment method configuration, found 2',
    );
    const none = stubClient([]);
    await expect(none.gateway.getLinkAtCheckout()).rejects.toThrow('found 0');
  });

  it('sends exactly the Link preference and counts one write', async () => {
    const { gateway, updates } = stubClient([config('on')]);
    const state = await presentState(gateway);
    await gateway.switchLinkOff(state.configId, state.others);
    const onlyLink = Object.fromEntries([
      ['link', { display_preference: { preference: 'off' } }],
    ]);
    expect(updates).toEqual([['pmc_1', onlyLink]]);
    expect(gateway.writeCalls).toBe(1);
  });

  it('refuses and says which method when Stripe changed another one', async () => {
    const { gateway } = stubClient([config('on')], () =>
      config('off', { google_pay: method('off') }),
    );
    const state = await presentState(gateway);
    await expect(
      gateway.switchLinkOff(state.configId, state.others),
    ).rejects.toThrow('refused: Stripe changed google_pay');
  });

  it('chooses the configuration that is the default, whatever the order', async () => {
    const { gateway, updates } = stubClient(
      [
        config('on', { is_default: false }, 'pmc_not_default'),
        config('on', {}, 'pmc_default_one'),
      ],
      () => config('off', {}, 'pmc_default_one'),
    );
    const state = await presentState(gateway);
    expect(state.configId).toBe('pmc_default_one');
    await gateway.switchLinkOff(state.configId, state.others);
    expect(updates[0]?.[0]).toBe('pmc_default_one');
  });

  it('refuses when Stripe still shows Link on after the update', async () => {
    const { gateway } = stubClient([config('on')], () =>
      config('off', { link: method('off', 'on') }),
    );
    const state = await presentState(gateway);
    await expect(
      gateway.switchLinkOff(state.configId, state.others),
    ).rejects.toThrow('Stripe still shows Link on after the update');
  });
});

describe('stripe:sync with the real gateway', () => {
  async function applyWithReal(updated: () => unknown) {
    const fake = await linkOnAfterSync();
    const { gateway } = stubClient([config('on')], updated);
    const wired = Object.assign(fake, {
      getLinkAtCheckout: () => gateway.getLinkAtCheckout(),
      switchLinkOff: (id: string, others: Readonly<Record<string, string>>) =>
        gateway.switchLinkOff(id, others),
    });
    const lines: string[] = [];
    const attempt = run({
      argv: ['--apply'],
      env,
      workshopsDir,
      siteFile,
      now: BEFORE,
      createGateway: () => wired,
      out: (line) => lines.push(line),
    });
    return { attempt, lines };
  }

  it('fails and prints no applied line when Stripe changed another method', async () => {
    const { attempt, lines } = await applyWithReal(() =>
      config('off', { google_pay: method('off') }),
    );
    await expect(attempt).rejects.toThrow('refused: Stripe changed google_pay');
    expect(lines.join('\n')).not.toContain('applied switchLinkOff');
  });

  it('fails and prints no applied line when Stripe still shows Link on', async () => {
    const { attempt, lines } = await applyWithReal(() =>
      config('off', { link: method('off', 'on') }),
    );
    await expect(attempt).rejects.toThrow(
      'Stripe still shows Link on after the update',
    );
    expect(lines.join('\n')).not.toContain('applied switchLinkOff');
  });
});
