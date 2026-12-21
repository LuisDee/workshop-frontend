import { describe, expect, it } from 'vitest';
import { placesProblems } from '../../scripts/lib/sandbox-run/steps.mjs';

const paid = { state: 'paid' };
const refunded = { state: 'refunded' };

describe('the places step after a refund', () => {
  it('passes when availability counts the refunded buyer and places left went up', () => {
    expect(
      placesProblems({
        body: { kind: 'known', count: 3 },
        attendees: [paid, paid, refunded],
        derived: 2,
        refunded: { takenBefore: 3 },
      }),
    ).toEqual([]);
  });

  it('fails when availability disagrees with the attendees in any state', () => {
    const out = placesProblems({
      body: { kind: 'known', count: 2 },
      attendees: [paid, paid, refunded],
      derived: 2,
      refunded: { takenBefore: 3 },
    });
    expect(out.join()).toMatch(/availability says 2 taken.*holds 3/);
  });

  it('fails when places left did not go up after the refund', () => {
    const out = placesProblems({
      body: { kind: 'known', count: 3 },
      attendees: [paid, paid, paid],
      derived: 3,
      refunded: { takenBefore: 3 },
    });
    expect(out.join()).toMatch(/places left did not go up/);
  });

  it('fails when the availability answer is unknown, and says so', () => {
    const out = placesProblems({
      body: { kind: 'unknown' },
      attendees: [paid],
      derived: 1,
      refunded: undefined,
    });
    expect(out.join()).toMatch(/kind unknown, not known/);
  });

  it('leaves failed attempts out of the count it compares', () => {
    expect(
      placesProblems({
        body: { kind: 'known', count: 1 },
        attendees: [paid, { state: 'failed' }],
        derived: 1,
        refunded: undefined,
      }),
    ).toEqual([]);
  });
});
