import { row } from './output.mjs';
import { STEPS } from './steps.mjs';

/**
 * @typedef {object} Step
 * @property {string} id
 * @property {string} title
 * @property {readonly string[]} needs env names the step reads
 * @property {(ctx: import('./steps.mjs').Ctx) => Promise<import('./output.mjs').Row>} run
 */

/** @type {readonly Step[]} */
export const PLAN = STEPS;

export const ENV_NAMES = [
  'STRIPE_SECRET_KEY',
  'RESEND_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  'ATTENDEES_DATABASE_ID',
  'SANDBOX_TEST_LINK_ID',
];

/** @param {readonly Step[]} plan */
export function planText(plan) {
  const names = [...new Set(plan.flatMap((s) => s.needs))];
  return [
    `Sandbox run plan: ${String(plan.length)} steps, no network call made by --dry.`,
    ...plan.map((s, at) => `  ${String(at + 1)}. ${s.id}: ${s.title}`),
    `Environment names read (values never printed): ${names.join(', ')}`,
  ].join('\n');
}

/**
 * Runs every step in order. A step that throws, or whose env is missing,
 * is a failed row; nothing is skipped silently.
 * @param {readonly Step[]} plan
 * @param {import('./steps.mjs').Ctx} ctx
 * @returns {Promise<import('./output.mjs').Row[]>}
 */
export async function runPlan(plan, ctx) {
  /** @type {import('./output.mjs').Row[]} */
  const rows = [];
  for (const step of plan) {
    const missing = step.needs.filter((name) => !ctx.has(name));
    if (missing.length > 0) {
      rows.push(
        row(step.id, false, `cannot run: ${missing.join(', ')} not set`),
      );
      continue;
    }
    try {
      const result = await step.run(ctx);
      rows.push({
        ...result,
        saw: ctx.redact(result.saw),
        evidence: result.evidence.map((e) => ctx.redact(e)),
      });
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      rows.push(
        row(
          step.id,
          false,
          ctx.redact(`step threw: ${said.split('\n')[0] ?? ''}`),
        ),
      );
    }
  }
  return rows;
}
