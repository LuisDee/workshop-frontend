import { describe, expect, test } from 'vitest';
import {
  judge,
  parseRow,
  renderMatrix,
  summary,
  type Observed,
  type Row,
  type Case,
} from '../../src/stripe/matrix';

const paidCase: Case = {
  id: 'card-ok',
  group: 'cards',
  expect: { payment: 'paid', countDelta: 1, reachesThanks: true },
  note: 'plain success card',
};
const unpaidCase: Case = {
  id: 'card-declined',
  group: 'cards',
  expect: { payment: 'unpaid', countDelta: 0, reachesThanks: false },
  note: 'declined card',
};
const thanks = 'https://example.test/thanks/?session_id=cs_1';

const paidSeen: Observed = {
  finalUrl: thanks,
  sessionStatus: 'complete',
  paymentStatus: 'paid',
  countBefore: 3,
  countAfter: 4,
  saw: 'thank-you page',
  error: null,
};
const declinedSeen: Observed = {
  finalUrl: 'https://checkout.stripe.com/c/pay/cs_2',
  sessionStatus: 'open',
  paymentStatus: 'unpaid',
  countBefore: 3,
  countAfter: 3,
  saw: 'card was declined',
  error: null,
};

describe('judge', () => {
  test('a paid case that reaches thanks and raises the count by one passes', () => {
    expect(judge(paidCase, paidSeen)).toEqual({
      verdict: 'PASS',
      reasons: [],
      moneyFault: false,
    });
  });

  test('a declined card that leaves the count alone passes', () => {
    expect(judge(unpaidCase, declinedSeen).verdict).toBe('PASS');
  });

  test('a paid session on a case that must not be paid is a money fault even when the count has not moved yet', () => {
    const result = judge(unpaidCase, {
      ...declinedSeen,
      sessionStatus: 'complete',
      paymentStatus: 'paid',
    });
    expect(result.verdict).toBe('FAIL');
    expect(result.moneyFault).toBe(true);
    expect(result.reasons.join(' ')).toMatch(/must not be paid/);
  });

  test('a count that rises on an unpaid case is a money fault', () => {
    const result = judge(unpaidCase, { ...declinedSeen, countAfter: 4 });
    expect(result.verdict).toBe('FAIL');
    expect(result.moneyFault).toBe(true);
    expect(result.reasons.join(' ')).toContain('count rose');
  });

  test('a second charge on reload is a money fault', () => {
    const result = judge(paidCase, { ...paidSeen, countAfter: 5 });
    expect(result.moneyFault).toBe(true);
    expect(result.reasons.join(' ')).toContain('expected 1');
  });

  test('a paid session that does not land on our thanks page is a money fault', () => {
    const result = judge(paidCase, {
      ...paidSeen,
      finalUrl: 'https://example.test/',
    });
    expect(result.verdict).toBe('FAIL');
    expect(result.moneyFault).toBe(true);
    expect(result.reasons.join(' ')).toContain('/thanks/?session_id=');
  });

  test('a browser error with no money movement is a failure, not a money fault', () => {
    const result = judge(paidCase, {
      ...paidSeen,
      finalUrl: 'https://checkout.stripe.com/c/pay/cs_3',
      sessionStatus: 'open',
      paymentStatus: 'unpaid',
      countAfter: 3,
      error: 'locator #cardNumber not found',
    });
    expect(result.verdict).toBe('FAIL');
    expect(result.moneyFault).toBe(false);
    expect(result.reasons.join(' ')).toContain('locator #cardNumber not found');
  });

  test('a missing session with a paid case fails and names the payment status', () => {
    const result = judge(paidCase, {
      ...paidSeen,
      sessionStatus: null,
      paymentStatus: null,
      finalUrl: 'https://example.test/',
      countAfter: 3,
    });
    expect(result.verdict).toBe('FAIL');
    expect(result.moneyFault).toBe(false);
    expect(result.reasons.join(' ')).toContain('payment');
  });

  test('a declared CANNOT case is not judged and keeps its reason', () => {
    const result = judge(
      { ...paidCase, cannot: 'sandbox has no 3DS test mode' },
      { ...paidSeen, countAfter: 99 },
    );
    expect(result).toEqual({
      verdict: 'CANNOT',
      reasons: ['sandbox has no 3DS test mode'],
      moneyFault: false,
    });
  });
});

const row = (over: Partial<Row>): Row => ({
  id: 'card-ok',
  group: 'cards',
  expect: paidCase.expect,
  observed: paidSeen,
  verdict: 'PASS',
  reasons: [],
  moneyFault: false,
  note: 'plain success card',
  ...over,
});

describe('summary', () => {
  test('counts each verdict', () => {
    const rows = [
      row({}),
      row({ verdict: 'PASS' }),
      row({ verdict: 'FAIL', reasons: ['x'] }),
      row({ verdict: 'CANNOT', reasons: ['y'] }),
    ];
    expect(summary(rows)).toEqual({ pass: 2, fail: 1, cannot: 1 });
  });
});

describe('renderMatrix', () => {
  const cannotRow = row({
    id: '3ds',
    verdict: 'CANNOT',
    reasons: ['sandbox has no 3DS test mode'],
    observed: {
      finalUrl: '',
      sessionStatus: null,
      paymentStatus: null,
      countBefore: null,
      countAfter: null,
      saw: '',
      error: null,
    },
  });
  const lines = (rows: Row[]) => renderMatrix(rows).trim().split('\n');

  test('ends with the exact summary line', () => {
    const out = lines([row({}), cannotRow]);
    expect(out[out.length - 1]).toBe('1 PASS, 0 FAIL, 1 CANNOT');
  });

  test('has the seven columns and keeps input order', () => {
    const out = lines([cannotRow, row({})]);
    expect(out[0]).toBe(
      '| case | what the buyer saw | final URL | payment status (Stripe) | count before to after | verdict | reason |',
    );
    expect(out[2]).toContain('3ds');
    expect(out[3]).toContain('card-ok');
  });

  test('leaves no blank cell, even for a CANNOT row', () => {
    const cells = lines([cannotRow, row({})])
      .filter((l) => l.startsWith('|'))
      .flatMap((l) => l.slice(1, -1).split(' | '));
    expect(cells.filter((c) => c.trim() === '')).toEqual([]);
  });

  test('escapes pipes and newlines in cells', () => {
    const out = lines([
      row({
        observed: { ...paidSeen, saw: 'a | b\nsecond line' },
        reasons: ['x|y'],
      }),
    ]);
    const body = out[2] ?? '';
    expect(body).toContain('a \\| b second line');
    expect(body).toContain('x\\|y');
    expect(out.filter((l) => l.startsWith('|'))).toHaveLength(3);
  });
});

describe('parseRow', () => {
  test('reads a row written by the script', () => {
    expect(parseRow(JSON.stringify(row({})))).toEqual(row({}));
  });

  test('rejects text that is not JSON and says so', () => {
    expect(() => parseRow('{nope')).toThrow(/not JSON/);
  });

  test('rejects a row with a bad verdict and names the field', () => {
    const bad = JSON.stringify({ ...row({}), verdict: 'MAYBE' });
    expect(() => parseRow(bad)).toThrow(/verdict/);
  });
});
