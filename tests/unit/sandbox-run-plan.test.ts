import { describe, expect, it } from 'vitest';
import {
  PLAN,
  planText,
  runPlan,
} from '../../scripts/lib/sandbox-run/plan.mjs';
import { row } from '../../scripts/lib/sandbox-run/output.mjs';
import { redact } from '../../scripts/lib/sandbox-run/safety.mjs';

type Ctx = Parameters<typeof runPlan>[1];

function fakeCtx(have: readonly string[]): Ctx {
  return {
    has: (name: string) => have.includes(name),
    redact: (text: string) => redact(text, ['hunter2']),
  } as unknown as Ctx;
}

describe('the sandbox run plan', () => {
  it('has the nine steps in the order the owner asked for', () => {
    expect(PLAN.map((step) => step.id)).toEqual([
      'home',
      'buy',
      'thanks',
      'record',
      'email',
      'free-booking',
      'refund',
      'places',
      'door-list',
    ]);
  });

  it('prints every step and the env names but no value', () => {
    const text = planText(PLAN);
    for (const step of PLAN) expect(text).toContain(step.id);
    for (const name of [
      'STRIPE_SECRET_KEY',
      'RESEND_API_KEY',
      'CLOUDFLARE_API_TOKEN',
      'SANDBOX_TEST_LINK_ID',
    ]) {
      expect(text).toContain(name);
    }
  });

  it('turns a step that cannot run into a failed row that says why, never a skip', async () => {
    const plan = [
      {
        id: 'a',
        title: 'A',
        needs: ['NEEDED'],
        run: () => Promise.resolve(row('a', true, 'ok')),
      },
      {
        id: 'b',
        title: 'B',
        needs: [],
        run: () => Promise.resolve(row('b', true, 'ok')),
      },
    ];
    const rows = await runPlan(plan, fakeCtx([]));
    expect(rows.map((r) => r.id)).toEqual(['a', 'b']);
    expect(rows[0]).toMatchObject({ pass: false });
    expect(rows[0]?.saw).toContain('NEEDED');
    expect(rows[1]?.pass).toBe(true);
  });

  it('turns a thrown error into a failed row, redacted, and carries on', async () => {
    const plan = [
      {
        id: 'a',
        title: 'A',
        needs: [],
        run: () => Promise.reject(new Error('bad hunter2 here')),
      },
      {
        id: 'b',
        title: 'B',
        needs: [],
        run: () => Promise.resolve(row('b', true, 'ok hunter2')),
      },
    ];
    const rows = await runPlan(plan, fakeCtx([]));
    expect(rows[0]?.pass).toBe(false);
    expect(rows[0]?.saw).not.toContain('hunter2');
    expect(rows[1]?.saw).not.toContain('hunter2');
    expect(rows).toHaveLength(2);
  });
});
