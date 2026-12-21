import { describe, expect, it } from 'vitest';
import {
  doorRowProblems,
  outboxProblem,
} from '../../scripts/lib/sandbox-run/steps.mjs';

describe('the confirmation outbox row', () => {
  it('passes when the log holds a sent event', () => {
    expect(
      outboxProblem(
        [
          { kind: 'confirmation', event: 'claimed', seq: 1 },
          { kind: 'confirmation', event: 'sent', seq: 2 },
        ],
        'confirmation',
      ),
    ).toBeUndefined();
  });

  it('fails when the row exists but was never sent', () => {
    expect(
      outboxProblem(
        [{ kind: 'confirmation', event: 'retry', seq: 1 }],
        'confirmation',
      ),
    ).toMatch(/not sent \(log: retry\)/);
  });

  it('fails when the row is absent or only the notice exists', () => {
    expect(outboxProblem([], 'confirmation')).toMatch(/no confirmation outbox/);
    expect(
      outboxProblem(
        [{ kind: 'organiser-notice', event: 'sent', seq: 1 }],
        'confirmation',
      ),
    ).toMatch(/no confirmation outbox/);
  });
});

describe("this run's door-list row", () => {
  const good = {
    name: 'Test Buyer',
    email: 'delivered+abc@resend.dev',
    instagram: '@sandbox_run_test',
  };

  it('passes with name, email and instagram', () => {
    expect(doorRowProblems(good)).toEqual([]);
  });

  it('names each missing field', () => {
    const out = doorRowProblems({
      name: 'Name not given',
      email: null,
      instagram: null,
    }).join('; ');
    expect(out).toMatch(/name "Name not given"/);
    expect(out).toMatch(/no email/);
    expect(out).toMatch(/Instagram "none"/);
  });
});
