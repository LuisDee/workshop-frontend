import { describe, expect, it } from 'vitest';
import {
  buildResults,
  buildSummary,
  exitCodeFor,
  row,
} from '../../scripts/lib/sandbox-run/output.mjs';

const rows = [
  row('home', true, 'saw the page', ['shots/home-402.png']),
  row('buy', false, 'total | wrong', [
    'shots/checkout-filled.png',
    'cs_test_1',
  ]),
];
const meta = {
  site: 'https://x.example',
  startedAt: '2027-01-01T00:00:00.000Z',
  finishedAt: '2027-01-01T00:05:00.000Z',
};

describe('results.json', () => {
  it('holds one {id, pass, saw, evidence} row per step and the overall result', () => {
    const out = buildResults(rows, meta);
    expect(out.pass).toBe(false);
    expect(out.rows).toEqual([
      {
        id: 'home',
        pass: true,
        saw: 'saw the page',
        evidence: ['shots/home-402.png'],
      },
      {
        id: 'buy',
        pass: false,
        saw: 'total | wrong',
        evidence: ['shots/checkout-filled.png', 'cs_test_1'],
      },
    ]);
  });
});

describe('summary.md', () => {
  const titles = [
    { id: 'home', title: 'Home page' },
    { id: 'buy', title: 'Buy' },
  ];
  it('is one table with a line per row and a FAIL verdict when a row fails', () => {
    const md = buildSummary(rows, titles, meta);
    const lines = md.split('\n').filter((l) => l.startsWith('|'));
    expect(lines).toHaveLength(2 + rows.length);
    expect(md).toContain('Result: FAIL (1 of 2 rows passed)');
    expect(lines[2]).toContain('PASS');
    expect(lines[3]).toContain('FAIL');
    expect(lines[3]).toContain('total \\| wrong');
  });

  it('says PASS only when every row passes', () => {
    const md = buildSummary([row('home', true, 'ok')], titles, meta);
    expect(md).toContain('Result: PASS (1 of 1 rows passed)');
  });
});

describe('exit code', () => {
  it('is non-zero when any row fails and when there are no rows', () => {
    expect(exitCodeFor(rows)).not.toBe(0);
    expect(exitCodeFor([])).not.toBe(0);
    expect(exitCodeFor([row('a', true, 'ok'), row('b', true, 'ok')])).toBe(0);
  });
});
