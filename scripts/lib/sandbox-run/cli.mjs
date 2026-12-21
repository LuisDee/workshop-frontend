import { ENV_NAMES, planText } from './plan.mjs';
import { buildResults, buildSummary, exitCodeFor, row } from './output.mjs';
import {
  Refused,
  assertNotProduction,
  assertPinnedAccount,
  assertSafeKey,
  assertSafeSite,
  redact as maskSecrets,
} from './safety.mjs';

/**
 * @typedef {object} RunResult
 * @property {import('./output.mjs').Row[]} rows
 * @property {(text: string) => string} redact
 */

/**
 * @typedef {object} Deps
 * @property {readonly string[]} argv
 * @property {Readonly<Record<string, string | undefined>>} env
 * @property {string} sandboxUrl
 * @property {readonly import('./plan.mjs').Step[]} plan
 * @property {(text: string) => void} out
 * @property {(text: string) => void} err
 * @property {(file: string, text: string) => void} write
 * @property {() => Date} now
 * @property {(env: Readonly<Record<string, string | undefined>>) => Promise<{ actual: string; pinned: string }>} account reads the account the key belongs to and the account the project pins
 * @property {(job: { site: string; out: string; env: Readonly<Record<string, string | undefined>> }) => Promise<RunResult>} run
 */

const USAGE =
  'Use: npm run -s sandbox:run -- --site <url> --out <dir> [--test-link <plink id>] [--dry]';

/** @param {readonly string[]} argv */
export function parseArgs(argv) {
  /** @type {{ site?: string; out?: string; testLink?: string; dry: boolean }} */
  const options = { dry: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--dry') {
      options.dry = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Refused(`${String(flag)} needs a value. ${USAGE}`);
    }
    i += 1;
    if (flag === '--site') options.site = value;
    else if (flag === '--out') options.out = value;
    else if (flag === '--test-link') options.testLink = value;
    else throw new Refused(`unknown flag ${String(flag)}. ${USAGE}`);
  }
  return options;
}

/**
 * @param {Deps} deps
 * @returns {Promise<number>}
 */
export async function main(deps) {
  try {
    assertNotProduction(deps.env);
    const options = parseArgs(deps.argv);
    if (options.site === undefined)
      throw new Refused(`--site is required. ${USAGE}`);
    const site = assertSafeSite(options.site, deps.sandboxUrl);
    if (deps.env.STRIPE_SECRET_KEY !== undefined || !options.dry) {
      assertSafeKey(deps.env);
    }
    if (options.dry) {
      deps.out(`${planText(deps.plan)}\nSite: ${site}`);
      return 0;
    }
    if (options.out === undefined)
      throw new Refused(`--out is required. ${USAGE}`);
    const { actual, pinned } = await deps.account(deps.env);
    assertPinnedAccount(actual, pinned);
    const env = {
      ...deps.env,
      ...(options.testLink === undefined
        ? {}
        : { SANDBOX_TEST_LINK_ID: options.testLink }),
    };
    const startedAt = deps.now().toISOString();
    /** @type {import('./cli.mjs').RunResult} */
    let result;
    try {
      result = await deps.run({ site, out: options.out, env });
    } catch (error) {
      const secrets = [
        env.STRIPE_SECRET_KEY ?? '',
        env.RESEND_API_KEY ?? '',
        env.CLOUDFLARE_API_TOKEN ?? '',
        env.CLOUDFLARE_ACCOUNT_ID ?? '',
        env.ATTENDEES_DATABASE_ID ?? '',
      ];
      /** @param {string} text */
      const redact = (text) => maskSecrets(text, secrets);
      const said = error instanceof Error ? error.message : String(error);
      deps.err(`sandbox:run stopped: ${redact(said)}`);
      result = {
        rows: [row('run', false, redact(`the run stopped: ${said}`))],
        redact,
      };
    }
    const { rows, redact } = result;
    const meta = { site, startedAt, finishedAt: deps.now().toISOString() };
    const results = `${JSON.stringify(buildResults(rows, meta), null, 2)}\n`;
    deps.write('results.json', redact(results));
    deps.write('summary.md', redact(buildSummary(rows, deps.plan, meta)));
    const code = exitCodeFor(rows);
    deps.out(
      `Sandbox run ${code === 0 ? 'PASS' : 'FAIL'}: ${String(rows.filter((r) => r.pass).length)} of ${String(rows.length)} rows passed. See summary.md in ${options.out}.`,
    );
    return code;
  } catch (error) {
    deps.err(
      `sandbox:run refused: ${error instanceof Error ? error.message : String(error)}`,
    );
    return error instanceof Refused ? 2 : 1;
  }
}

export { ENV_NAMES };
