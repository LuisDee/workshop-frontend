import { canSell } from './offer';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'astro/zod';
import { checkEnvironment, scrubKeys } from '../env/guard';
import { parseEnvironment } from '../env/parse';
import { siteSchema } from '../lib/content-schema';
import { loadWorkshops } from '../lib/workshop-files';
import { observe, sync, SyncFailed } from './apply';
import { desiredFrom, placesReturnedOn, roleOfLink } from './desired';
import { assertPinned } from './connect';
import { generationOf } from './generation';
import { driftOf } from './drift';
import {
  readOnly,
  StripePermissionDenied,
  type ReadGateway,
  type StripeGateway,
} from './gateway';
import {
  LINK_NOT_CHECKED,
  type LinkAtCheckout,
  linkDrift,
  planLinkSetting,
  renderLinkSwitch,
} from './link-setting';
import { plan } from './plan';
import { findStrays, reportStrays } from './strays';
import {
  renderAction,
  renderBuyLink,
  renderDrift,
  renderPlan,
  renderTestBooking,
} from './render';

export interface RunOptions {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly workshopsDir: string;
  readonly siteFile: string;
  readonly createGateway: (secretKey: string) => StripeGateway;
  readonly out: (line: string) => void;
  readonly now?: Date;
}

interface Flags {
  readonly apply: boolean;
  readonly archiveStrays: boolean;
  readonly check: boolean;
  readonly expectDigest: string | undefined;
  readonly live: boolean;
  readonly recreate: boolean;
  readonly siteUrl: string | undefined;
}

function parseFlags(
  argv: readonly string[],
  liveApplyNeedsDigest: boolean,
): Flags {
  let siteUrl: string | undefined;
  let applyFlag = false;
  let check = false;
  let expectDigest: string | undefined;
  let live = false;
  let recreate = false;
  let strays = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') applyFlag = true;
    else if (arg === '--check') check = true;
    else if (arg === '--live') live = true;
    else if (arg === '--recreate') recreate = true;
    else if (arg === '--archive-strays') strays = true;
    else if (arg === '--expect-digest') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error('--expect-digest needs a value');
      if (!/^[0-9a-f]{64}$/.test(value)) {
        throw new Error(
          '--expect-digest needs 64 lower-case hex characters, the plan digest of a dry run',
        );
      }
      expectDigest = value;
      i += 1;
    } else if (arg === '--site-url') {
      const value = argv[i + 1];
      if (value === undefined) throw new Error('--site-url needs a value');
      siteUrl = value;
      i += 1;
    } else {
      throw new Error(`unknown flag ${String(arg)}`);
    }
  }
  if (applyFlag && check) {
    throw new Error('--check and --apply cannot be used together');
  }
  if (live && siteUrl !== undefined) {
    throw new Error(
      '--live takes its site url from the site file, not --site-url',
    );
  }
  if (recreate && !applyFlag) {
    throw new Error('--recreate only works with --apply');
  }
  if (expectDigest !== undefined && !applyFlag) {
    throw new Error('--expect-digest only works with --apply');
  }
  if (liveApplyNeedsDigest && live && applyFlag && expectDigest === undefined) {
    throw new Error(
      '--live --apply needs --expect-digest: run the dry run (--live without --apply) and pass its plan digest',
    );
  }
  return {
    apply: applyFlag,
    archiveStrays: strays,
    check,
    expectDigest,
    live,
    recreate,
    siteUrl,
  };
}

const PLACEHOLDER_HOST =
  /(^|\.)(localhost|workers\.dev)$|\.(example|test|invalid)$/;

/** The live job returns buyers to this address, so it must be a real https site: no placeholder, IP address or dotless host. */
function assertRealLiveSite(url: string): void {
  const { protocol, hostname } = new URL(url);
  const bare = hostname.replace(/^\[|\]$/g, '');
  if (
    protocol !== 'https:' ||
    PLACEHOLDER_HOST.test(hostname) ||
    isIP(bare) !== 0 ||
    !bare.includes('.')
  ) {
    throw new Error(
      `--live needs the real https site address, but the site file has ${hostname}`,
    );
  }
}

export function resolveSiteUrl(flags: Flags, siteFile: string): string {
  if (flags.siteUrl !== undefined) return flags.siteUrl;
  const parsed = siteSchema.safeParse(
    JSON.parse(readFileSync(siteFile, 'utf8')),
  );
  if (!parsed.success) {
    throw new Error(
      `${path.basename(siteFile)}: ${z.prettifyError(parsed.error)}`,
    );
  }
  const url = flags.live ? parsed.data.url : parsed.data.sandboxUrl;
  if (url === undefined) {
    throw new Error(
      'no site url: pass --site-url or set sandboxUrl in the site file, so the payment link returns to a real site',
    );
  }
  if (flags.live) assertRealLiveSite(url);
  return url;
}

export interface Outcome {
  readonly writeCalls: number;
  readonly drifted: number;
}

/** The only way out of a run: every line and every error passes through scrubKeys. */
export function scrubbed<
  O extends {
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly out: (line: string) => void;
  },
>(options: O, body: (options: O) => Promise<Outcome>): Promise<Outcome> {
  const secret = options.env.STRIPE_SECRET_KEY;
  const refuse = (error: unknown): never => {
    throw new Error(
      scrubKeys(error instanceof Error ? error.message : String(error), secret),
    );
  };
  return body({
    ...options,
    out: (line) => {
      options.out(scrubKeys(line, secret));
    },
  }).catch(refuse);
}

export function run(options: RunOptions): Promise<Outcome> {
  return scrubbed(options, runUnscrubbed);
}

/** Flags, environment and site address, before any call to Stripe. */
export function prepare(
  options: Pick<RunOptions, 'argv' | 'env' | 'siteFile'>,
  /** The sync applies a plan, so a live apply names the plan it read. The endpoint command has no plan. */
  { liveApplyNeedsDigest = true }: { liveApplyNeedsDigest?: boolean } = {},
) {
  const flags = parseFlags(options.argv, liveApplyNeedsDigest);
  const config = parseEnvironment(options.env);
  const { environment } = config;
  if (flags.live && environment !== 'production') {
    throw new Error('--live needs APP_ENV=production');
  }
  if (environment === 'production' && !flags.live) {
    throw new Error('APP_ENV=production needs --live');
  }
  const guard = checkEnvironment({ ...config, offline: true });
  if (!guard.ok) throw new Error(guard.message);
  if (config.stripeSecretKey === undefined) {
    throw new Error('STRIPE_SECRET_KEY is missing');
  }
  if (flags.live && !config.stripeSecretKey.startsWith('rk_live_')) {
    const prefix = /^[a-z]{2}_live_/.exec(config.stripeSecretKey)?.[0];
    throw new Error(
      `--live needs a restricted key (rk_live_), got ${prefix ?? 'another kind of key'}`,
    );
  }
  return {
    flags,
    environment,
    key: config.stripeSecretKey,
    siteUrl: resolveSiteUrl(flags, options.siteFile),
  };
}

/** Refuses a key that belongs to another account than the one pinned. */
export async function pinAccount(
  options: Pick<RunOptions, 'createGateway'>,
  prepared: Pick<ReturnType<typeof prepare>, 'environment' | 'key'>,
) {
  const gateway = options.createGateway(prepared.key);
  const writesBefore = gateway.writeCalls;
  const account = await assertPinned(gateway, prepared.environment);
  return { gateway, writesBefore, account };
}

async function connect(options: RunOptions) {
  const prepared = prepare(options);
  const workshops = loadWorkshops(options.workshopsDir);
  return {
    ...prepared,
    workshops,
    ...(await pinAccount(options, prepared)),
  };
}

/** Sorted, whitespace-normalised, no clock: the same plan gives the same hash. */
function digestOf(wouldWrite: readonly string[]): string {
  const lines = wouldWrite
    .map((line) =>
      line
        .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '<time>')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

const yesNo = (value: boolean) => (value ? 'yes' : 'no');

/** Ids and yes/no only, so the owner can read the account before approving. */
async function printAccountChecks(
  gateway: ReadGateway,
  out: (line: string) => void,
) {
  const checks = await gateway.accountChecks();
  out(`account id: ${checks.id}`);
  out(`charges enabled: ${yesNo(checks.chargesEnabled)}`);
  out(`payouts enabled: ${yesNo(checks.payoutsEnabled)}`);
  out(`business name: ${checks.businessName ?? 'none'}`);
  out(
    `bank on file: ${checks.bankOnFile === 'unknown' ? 'unknown (key cannot read it)' : yesNo(checks.bankOnFile)}`,
  );
}

type LinkStep = 'checked' | 'not checked';

export const LINK_LEFT_TO_ORGANISER =
  'link: left to the organiser (Dashboard > Settings > Payment methods)';

async function linkStep(
  gateway: StripeGateway,
  mode: 'check' | 'dry run' | 'apply',
  live: boolean,
  out: (line: string) => void,
): Promise<{ step: LinkStep; drifted: number }> {
  if (live) {
    // Link is an account-wide setting on the organiser's default payment
    // method configuration. A Payment Link cannot be tied to another
    // configuration, so the live job neither reads nor writes it.
    out('');
    out(LINK_LEFT_TO_ORGANISER);
    return { step: 'checked', drifted: 0 };
  }
  out('\naccount payment methods');
  let state: LinkAtCheckout;
  try {
    state = await readOnly(gateway).getLinkAtCheckout();
  } catch (error) {
    if (!(error instanceof StripePermissionDenied)) throw error;
    out(`  ${LINK_NOT_CHECKED}`);
    return { step: 'not checked', drifted: 0 };
  }
  const switchOff = planLinkSetting(state);
  if (switchOff === undefined || state.kind === 'none') {
    out(state.kind === 'none' ? '  link: not offered' : '  link: off');
    return { step: 'checked', drifted: 0 };
  }
  if (mode === 'check') {
    out(`  ${renderDrift(linkDrift(switchOff))}`);
    return { step: 'checked', drifted: 1 };
  }
  out(`  ${renderLinkSwitch(switchOff)}`);
  if (mode === 'apply') {
    try {
      await gateway.switchLinkOff(switchOff.configId, state.others);
    } catch (error) {
      if (!(error instanceof StripePermissionDenied)) throw error;
      out(
        '  link is still ON: the key cannot write payment method configurations (needs payment_method_configurations_write)',
      );
      return { step: 'checked', drifted: 1 };
    }
    out(`  applied ${switchOff.kind} ${switchOff.configId}`);
  }
  return { step: 'checked', drifted: 0 };
}

async function runUnscrubbed(options: RunOptions): Promise<Outcome> {
  const { out } = options;
  const now = options.now ?? new Date();
  const {
    flags,
    siteUrl,
    environment,
    workshops,
    gateway,
    writesBefore,
    account,
  } = await connect(options);

  if (flags.check) {
    const reader = readOnly(gateway);
    out(`stripe:verify  env=${environment}  account=${account.id}`);
    if (flags.live) await printAccountChecks(gateway, out);
    let drifted = 0;
    for (const workshop of workshops) {
      const desired = {
        ...desiredFrom(workshop, siteUrl, now),
        ...placesReturnedOn(workshop, environment),
        generation: await generationOf(workshop, siteUrl),
      };
      out(`\nworkshop ${workshop.slug}`);
      const observed = await observe(reader, desired);
      const drifts = driftOf(plan(desired, observed), observed, desired);
      if (drifts.length === 0) out('  in sync');
      for (const line of drifts) out(`  ${renderDrift(line)}`);
      drifted += drifts.length;
    }
    const link = await linkStep(gateway, 'check', flags.live, out);
    drifted += link.drifted;
    const note = link.step === 'checked' ? '' : ' (link setting not checked)';
    out(
      drifted === 0
        ? `\nin sync${note}`
        : `\ndrift: ${String(drifted)} ${drifted === 1 ? 'field differs' : 'fields differ'} from the workshop file`,
    );
    return { writeCalls: gateway.writeCalls - writesBefore, drifted };
  }

  out(
    `stripe:sync ${flags.apply ? 'apply' : 'dry run'}  env=${environment}  account=${account.id}`,
  );
  if (flags.live) await printAccountChecks(gateway, out);

  // One read of Stripe, one clock: the plan the digest covers is the plan applied.
  const wouldWrite: string[] = [];
  const planned = [];
  for (const workshop of workshops) {
    const desired = {
      ...desiredFrom(workshop, siteUrl, now),
      ...placesReturnedOn(workshop, environment),
      generation: await generationOf(workshop, siteUrl),
    };
    const observed = await observe(gateway, desired);
    const actions = plan(desired, observed);
    for (const action of actions) {
      wouldWrite.push(`${workshop.slug}: ${renderAction(action)}`);
    }
    planned.push({ workshop, desired, observed, actions });
  }
  const strays = flags.archiveStrays
    ? await findStrays(
        gateway,
        workshops.map((w) => desiredFrom(w, siteUrl, now).product.name),
      )
    : undefined;
  for (const stray of strays?.archive ?? []) {
    wouldWrite.push(`will archive: ${stray.id} ${stray.kind}`);
  }
  const digest = digestOf(wouldWrite);
  if (flags.expectDigest !== undefined && flags.expectDigest !== digest) {
    throw new Error(
      `refused: the plan changed since the plan job (expected ${flags.expectDigest}, now ${digest}). Nothing was written.`,
    );
  }

  for (const { workshop, desired, observed, actions } of planned) {
    out(`\nworkshop ${workshop.slug}`);
    for (const line of renderPlan(actions)) out(`  ${line}`);
    if (flags.apply) {
      try {
        for (const { action, id } of await sync(gateway, desired, observed)) {
          out(`  applied ${action.kind} ${id ?? ''}`.trimEnd());
        }
      } catch (error) {
        if (error instanceof SyncFailed) {
          for (const id of error.restored) out(`  restored: ${id}`);
        }
        throw error;
      }
    }
    const after = await observe(gateway, desired);
    const { links } = after;
    if (desired.tiers.length === 0) {
      out('  not on sale: every buy link is closed');
    }
    for (const { tier } of desired.tiers) {
      const candidates = links.filter((l) => roleOfLink(l) === tier);
      const link = candidates
        .filter(canSell)
        .sort((a, b) => a.created - b.created)[0];
      if (!link && candidates.length) out(`  buy link ${tier}: closed`);
      else out(`  ${renderBuyLink(tier, link?.url)}`);
    }
    for (const line of renderTestBooking(desired, after)) out(`  ${line}`);
  }
  if (strays !== undefined) {
    out('');
    await reportStrays(gateway, strays, out, flags.apply);
  }
  const link = await linkStep(
    gateway,
    flags.apply ? 'apply' : 'dry run',
    flags.live,
    out,
  );
  if (!flags.apply) out(`plan digest: ${digest}`);
  const writeCalls = gateway.writeCalls - writesBefore;
  out(`\nwrite calls: ${String(writeCalls)}`);
  return { writeCalls, drifted: link.drifted };
}
