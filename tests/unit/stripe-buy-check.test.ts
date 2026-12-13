import { describe, expect, test } from 'vitest';
import {
  checkSession,
  parseSession,
  type Expected,
  type ObservedSession,
} from '../../src/stripe/buy-check';

const paid: Expected = {
  outcome: 'paid',
  amount: 6500,
  currency: 'usd',
  paymentLinkId: 'plink_1',
  accountId: 'acct_1',
};
const unpaid: Expected = { ...paid, outcome: 'unpaid' };

const completed: ObservedSession = {
  status: 'complete',
  paymentStatus: 'paid',
  amountTotal: 6500,
  currency: 'usd',
  paymentLinkId: 'plink_1',
  accountId: 'acct_1',
};
const open: ObservedSession = {
  ...completed,
  status: 'open',
  paymentStatus: 'unpaid',
};

const mentions = (lines: readonly string[], word: string) =>
  lines.some((line) => line.toLowerCase().includes(word));

describe('checkSession', () => {
  test('a completed, paid session matching everything passes when paid is expected', () => {
    expect(checkSession(paid, completed)).toEqual([]);
  });

  test('an open, unpaid session passes when unpaid is expected', () => {
    expect(checkSession(unpaid, open)).toEqual([]);
  });

  test('a wrong amount fails and names the amount', () => {
    const lines = checkSession(paid, { ...completed, amountTotal: 6000 });
    expect(lines).toHaveLength(1);
    expect(mentions(lines, 'amount')).toBe(true);
  });

  test('a wrong currency fails and names the currency', () => {
    const lines = checkSession(paid, { ...completed, currency: 'eur' });
    expect(lines).toHaveLength(1);
    expect(mentions(lines, 'currency')).toBe(true);
  });

  test('a wrong account fails and names the account', () => {
    const lines = checkSession(paid, { ...completed, accountId: 'acct_2' });
    expect(lines).toHaveLength(1);
    expect(mentions(lines, 'account')).toBe(true);
  });

  test('a wrong payment link fails and names the payment link', () => {
    const lines = checkSession(paid, {
      ...completed,
      paymentLinkId: 'plink_2',
    });
    expect(lines).toHaveLength(1);
    expect(mentions(lines, 'payment link')).toBe(true);
  });

  test('an unpaid session fails when paid is expected', () => {
    const lines = checkSession(paid, open);
    expect(lines.length).toBeGreaterThan(0);
    expect(mentions(lines, 'paid')).toBe(true);
  });

  test('a paid session fails when unpaid is expected', () => {
    const lines = checkSession(unpaid, completed);
    expect(lines.length).toBeGreaterThan(0);
    expect(mentions(lines, 'unpaid')).toBe(true);
  });

  test('every mismatch gets its own line', () => {
    const lines = checkSession(paid, {
      ...completed,
      amountTotal: 1,
      currency: 'eur',
    });
    expect(lines).toHaveLength(2);
  });
});

describe('parseSession', () => {
  const raw = {
    status: 'complete',
    payment_status: 'paid',
    amount_total: 6500,
    currency: 'usd',
    payment_link: 'plink_1',
    extra: 'ignored',
  };

  test('reads a session into the observed shape and attaches the account', () => {
    expect(parseSession(raw, 'acct_1')).toEqual(completed);
  });

  test('throws when a field is missing', () => {
    const rest = Object.fromEntries(
      Object.entries(raw).filter(([key]) => key !== 'amount_total'),
    );
    expect(() => parseSession(rest, 'acct_1')).toThrow(/amount_total/);
  });
});
