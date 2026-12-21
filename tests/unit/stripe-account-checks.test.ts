import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PINNED_ACCOUNTS, SANDBOX_ACCOUNT_ID } from '../../src/env/guard';
import { run } from '../../src/stripe/cli';
import { FakeStripe } from '../../src/stripe/fake';
import { createRealGateway, type StripeClient } from '../../src/stripe/real';
import {
  BEFORE,
  siteFileWith,
  withLiveDigest,
  workshopInput,
} from './stripe-support';

const workshopsDir = mkdtempSync(path.join(tmpdir(), 'account-checks-'));
writeFileSync(
  path.join(workshopsDir, 'one.json'),
  JSON.stringify(workshopInput),
);
const siteFile = siteFileWith({});

const liveKey = ['rk', 'live', 'SECRETSECRET1234567890'].join('_');
const LIVE_ACCOUNT = 'acct_1UotGCBgKkXm2pI9';
const pins = PINNED_ACCOUNTS as Record<string, string | undefined>;

async function liveRun(argv: string[], fake: FakeStripe): Promise<string[]> {
  const flags = await withLiveDigest(argv, (dry) => liveRun(dry, fake));
  const lines: string[] = [];
  const shipped = pins.production;
  pins.production = LIVE_ACCOUNT;
  try {
    await run({
      argv: flags,
      env: { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey },
      workshopsDir,
      siteFile,
      now: BEFORE,
      createGateway: () => fake,
      out: (line) => lines.push(line),
    });
  } finally {
    pins.production = shipped;
  }
  return lines;
}

const CHECK_LINES = [
  `account id: ${LIVE_ACCOUNT}`,
  'charges enabled: yes',
  'payouts enabled: yes',
  'business name: Test Business',
  'bank on file: yes',
];

function liveFake() {
  const fake = new FakeStripe(LIVE_ACCOUNT);
  fake.accountChecksState = {
    id: LIVE_ACCOUNT,
    chargesEnabled: true,
    payoutsEnabled: true,
    businessName: 'Test Business',
    bankOnFile: true,
  };
  return fake;
}

describe('the account checks the live job prints', () => {
  it('prints the five lines before any plan or applied line in a live apply', async () => {
    const lines = await liveRun(['--live', '--apply'], liveFake());
    const start = lines.indexOf(`account id: ${LIVE_ACCOUNT}`);
    expect(lines.slice(start, start + 5)).toEqual(CHECK_LINES);
    const firstWork = lines.findIndex(
      (line) => line.includes('workshop ') || line.includes('applied'),
    );
    expect(start).toBeGreaterThan(0);
    expect(start + 5).toBeLessThanOrEqual(firstWork);
  });

  it('prints the five lines before the drift lines in a live check', async () => {
    const lines = await liveRun(['--live', '--check'], liveFake());
    const start = lines.indexOf(`account id: ${LIVE_ACCOUNT}`);
    expect(lines.slice(start, start + 5)).toEqual(CHECK_LINES);
    const firstWork = lines.findIndex((line) => line.includes('workshop '));
    expect(start + 5).toBeLessThanOrEqual(firstWork);
  });

  it('prints them in a live dry run too', async () => {
    const lines = await liveRun(['--live'], liveFake());
    expect(lines).toContain('bank on file: yes');
  });

  it('prints unknown, not no, when the key cannot read the bank', async () => {
    const fake = liveFake();
    fake.accountChecksState = {
      ...fake.accountChecksState,
      bankOnFile: 'unknown',
    };
    const lines = await liveRun(['--live', '--check'], fake);
    expect(lines).toContain('bank on file: unknown (key cannot read it)');
    expect(lines).not.toContain('bank on file: no');
  });

  it('prints no for a missing bank, disabled payouts and charges, and none for a missing name', async () => {
    const fake = liveFake();
    fake.accountChecksState = {
      id: LIVE_ACCOUNT,
      chargesEnabled: false,
      payoutsEnabled: false,
      businessName: null,
      bankOnFile: false,
    };
    const lines = await liveRun(['--live', '--check'], fake);
    expect(lines).toContain('charges enabled: no');
    expect(lines).toContain('payouts enabled: no');
    expect(lines).toContain('business name: none');
    expect(lines).toContain('bank on file: no');
  });

  it('prints none of them in a run that is not live', async () => {
    const lines: string[] = [];
    await run({
      argv: ['--check'],
      env: {
        APP_ENV: 'development',
        STRIPE_SECRET_KEY: ['rk', 'test', 'SECRETSECRET1234567890'].join('_'),
      },
      workshopsDir,
      siteFile: siteFileWith({ sandboxUrl: 'https://sandbox.example' }),
      now: BEFORE,
      createGateway: () => new FakeStripe(SANDBOX_ACCOUNT_ID),
      out: (line) => lines.push(line),
    });
    expect(lines.join('\n')).not.toMatch(
      /charges enabled|payouts enabled|bank on file|business name/,
    );
  });
});

const PERSONAL = {
  email: 'steph.private@example.com',
  phone: '+34600111222',
  address: 'Calle Privada 12',
  last4: '9876',
  routing: '110000000',
  owner: 'Stephanie Privateperson',
};

const richAccount = {
  id: LIVE_ACCOUNT,
  charges_enabled: true,
  payouts_enabled: false,
  business_profile: {
    name: 'Test Business',
    support_phone: PERSONAL.phone,
    support_email: PERSONAL.email,
    support_address: { line1: PERSONAL.address },
  },
  email: PERSONAL.email,
  individual: { first_name: PERSONAL.owner, phone: PERSONAL.phone },
  external_accounts: {
    data: [
      { id: 'ba_1', last4: PERSONAL.last4, routing_number: PERSONAL.routing },
    ],
  },
};

const realWith = (account: unknown) =>
  createRealGateway(liveKey, {
    accounts: { retrieve: () => Promise.resolve(account) },
  } as unknown as StripeClient);

describe('the real account read', () => {
  it('returns only the five fields and none of the personal ones', async () => {
    const checks = await realWith(richAccount).accountChecks();
    expect(checks).toEqual({
      id: LIVE_ACCOUNT,
      chargesEnabled: true,
      payoutsEnabled: false,
      businessName: 'Test Business',
      bankOnFile: true,
    });
    const text = JSON.stringify(checks);
    for (const value of Object.values(PERSONAL)) {
      expect(text).not.toContain(value);
    }
  });

  it('reads no bank and no name as no and none', async () => {
    const checks = await realWith({
      id: LIVE_ACCOUNT,
      charges_enabled: false,
      payouts_enabled: false,
      external_accounts: { data: [] },
    }).accountChecks();
    expect(checks.bankOnFile).toBe(false);
    expect(checks.businessName).toBeNull();
  });

  it('reads an account whose bank list the key cannot see as unknown', async () => {
    const hidden = { ...richAccount, external_accounts: undefined };
    const checks = await realWith(hidden).accountChecks();
    expect(checks.bankOnFile).toBe('unknown');
  });

  it('never lets a personal field reach the printed output', async () => {
    const lines: string[] = [];
    const shipped = pins.production;
    pins.production = LIVE_ACCOUNT;
    try {
      await run({
        argv: ['--live', '--check'],
        env: { APP_ENV: 'production', STRIPE_SECRET_KEY: liveKey },
        workshopsDir,
        siteFile,
        now: BEFORE,
        createGateway: () => {
          const real = realWith(richAccount);
          const fake = new FakeStripe(LIVE_ACCOUNT);
          return Object.assign(fake, {
            account: () => real.account(),
            accountChecks: () => real.accountChecks(),
          });
        },
        out: (line) => lines.push(line),
      });
    } finally {
      pins.production = shipped;
    }
    const text = lines.join('\n');
    expect(text).toContain('payouts enabled: no');
    for (const value of Object.values(PERSONAL)) {
      expect(text).not.toContain(value);
    }
  });
});
