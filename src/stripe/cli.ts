import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'astro/zod';
import { PINNED_ACCOUNTS, checkEnvironment, scrubKeys } from '../env/guard';
import { parseEnvironment } from '../env/parse';
import {
  assertUniqueSlugs,
  siteSchema,
  workshopSchema,
  type Workshop,
} from '../lib/content-schema';
import { apply, observe } from './apply';
import { buyUrl, desiredFrom } from './desired';
import { driftOf } from './drift';
import { readOnly, type StripeGateway } from './gateway';
import { plan } from './plan';
import { renderDrift, renderPlan } from './render';

export interface RunOptions {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly workshopsDir: string;
  readonly siteFile: string;
  readonly createGateway: (secretKey: string) => StripeGateway;
  readonly out: (line: string) => void;
}

interface Flags {
  readonly apply: boolean;
  readonly check: boolean;
  readonly live: boolean;
  readonly siteUrl: string | undefined;
}

function parseFlags(argv: readonly string[]): Flags {
  let siteUrl: string | undefined;
  let applyFlag = false;
  let check = false;
  let live = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') applyFlag = true;
    else if (arg === '--check') check = true;
    else if (arg === '--live') live = true;
    else if (arg === '--site-url') {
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
  return { apply: applyFlag, check, live, siteUrl };
}

/** The return URL's origin: the flag, else the site file's sandboxUrl (or url for --live). No default. */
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
  return url;
}

export function loadWorkshops(dir: string): Workshop[] {
  const workshops = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const parsed = workshopSchema.safeParse(
        JSON.parse(readFileSync(path.join(dir, name), 'utf8')),
      );
      if (!parsed.success) {
        throw new Error(`${name}: ${z.prettifyError(parsed.error)}`);
      }
      return parsed.data;
    });
  assertUniqueSlugs(workshops);
  return workshops;
}

export interface Outcome {
  readonly writeCalls: number;
  readonly drifted: number;
}

/** The only way out of a run: every line and every error passes through scrubKeys. */
export function run(options: RunOptions): Promise<Outcome> {
  const secret = options.env.STRIPE_SECRET_KEY;
  const refuse = (error: unknown): never => {
    throw new Error(
      scrubKeys(error instanceof Error ? error.message : String(error), secret),
    );
  };
  return runUnscrubbed({
    ...options,
    out: (line) => {
      options.out(scrubKeys(line, secret));
    },
  }).catch(refuse);
}

async function connect(options: RunOptions) {
  const flags = parseFlags(options.argv);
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
  const pinned = PINNED_ACCOUNTS[environment];
  const siteUrl = resolveSiteUrl(flags, options.siteFile);
  const workshops = loadWorkshops(options.workshopsDir);

  const gateway = options.createGateway(config.stripeSecretKey);
  const writesBefore = gateway.writeCalls;
  const account = await readOnly(gateway).account();
  if (account.id !== pinned) {
    throw new Error(
      `the key belongs to ${account.id}, but ${environment} is pinned to ${String(pinned)}`,
    );
  }
  return {
    flags,
    siteUrl,
    environment,
    workshops,
    gateway,
    writesBefore,
    account,
  };
}

async function runUnscrubbed(options: RunOptions): Promise<Outcome> {
  const { out } = options;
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
    let drifted = 0;
    for (const workshop of workshops) {
      const desired = desiredFrom(workshop, siteUrl);
      out(`\nworkshop ${workshop.slug}`);
      const observed = await observe(reader, desired);
      const drifts = driftOf(plan(desired, observed), observed, desired);
      if (drifts.length === 0) out('  in sync');
      for (const line of drifts) out(`  ${renderDrift(line)}`);
      drifted += drifts.length;
    }
    out(
      drifted === 0
        ? '\nin sync'
        : `\ndrift: ${String(drifted)} ${drifted === 1 ? 'field differs' : 'fields differ'} from the workshop file`,
    );
    return { writeCalls: gateway.writeCalls - writesBefore, drifted };
  }

  out(
    `stripe:sync ${flags.apply ? 'apply' : 'dry run'}  env=${environment}  account=${account.id}`,
  );

  for (const workshop of workshops) {
    const desired = desiredFrom(workshop, siteUrl);
    out(`\nworkshop ${workshop.slug}`);
    const actions = plan(desired, await observe(gateway, desired));
    for (const line of renderPlan(actions)) out(`  ${line}`);
    if (flags.apply) {
      for (const { action, id } of await apply(gateway, actions)) {
        out(`  applied ${action.kind} ${id ?? ''}`.trimEnd());
      }
    }
    const { links } = await observe(gateway, desired);
    const link = links
      .filter((l) => l.active)
      .sort((a, b) => a.created - b.created)[0];
    out(
      link === undefined
        ? '  buy link: not created yet, run with --apply'
        : `  buy link: ${buyUrl(link.url, desired.earlyBird?.code)}`,
    );
  }
  const writeCalls = gateway.writeCalls - writesBefore;
  out(`\nwrite calls: ${String(writeCalls)}`);
  return { writeCalls, drifted: 0 };
}
