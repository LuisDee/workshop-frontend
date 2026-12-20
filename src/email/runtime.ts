import {
  assertUniqueSlugs,
  siteSchema,
  workshopSchema,
} from '../lib/content-schema';
import type { Site, Workshop } from '../lib/content-schema';
import site from '../content/site.json';
import { contentFiles } from '../record/content-files';
import { createD1Ledger, type D1Like } from '../record/d1-ledger';
import { describeFailure } from '../record/failure-reason';
import type { Ledger } from '../record/ledger';
import type { EmailCounts } from '../record/status';
import { parseEmailConfig, type RawEmailEnv } from './config';
import { drainDue, drainSession, type DrainDeps } from './drain';
import type { DrainReport, EmailMode, EmailSender } from './ports';
import { senderFor } from './select';
import { createD1EmailStore } from './store';
import { countsFor } from './state';

export interface EmailEnv extends RawEmailEnv {
  readonly DB: D1Like;
}

/** `refused` means the variables were wrong: nothing is sent, and the counts still show what waits. */
export interface EmailRuntime {
  readonly mode: EmailMode | 'refused';
  /** Resolves undefined when nothing was attempted. */
  drainSession(sessionId: string): Promise<DrainReport | undefined>;
  drainDue(): Promise<DrainReport | undefined>;
  /** Resolves null when email is off. Rejects when the outbox cannot be read, which the status route turns into null. */
  counts(): Promise<EmailCounts | null>;
}

export interface EmailOverrides {
  readonly sender?: EmailSender;
  readonly workshop?: Workshop;
  readonly site?: Site;
  readonly ledger?: Ledger;
  readonly now?: () => number;
  readonly log?: (line: Record<string, unknown>) => void;
}

const OFF: EmailRuntime = {
  mode: 'off',
  drainSession: () => Promise.resolve(undefined),
  drainDue: () => Promise.resolve(undefined),
  counts: () => Promise.resolve(null),
};

function oneWorkshop(): Workshop {
  const workshops = Object.values(contentFiles).map((file) =>
    workshopSchema.parse(file),
  );
  assertUniqueSlugs(workshops);
  const [only] = workshops;
  if (workshops.length !== 1 || only === undefined) {
    throw new Error(
      `expected one workshop in the content folder, found ${String(workshops.length)}`,
    );
  }
  return only;
}

export function buildEmailRuntime(
  env: EmailEnv,
  overrides: EmailOverrides = {},
): EmailRuntime {
  const log =
    overrides.log ??
    ((line) => {
      console.log(JSON.stringify(line));
    });
  const parsed = parseEmailConfig(env);
  if (parsed.ok && parsed.config.mode === 'off') return OFF;

  const now = overrides.now ?? (() => Math.floor(Date.now() / 1000));
  const store = createD1EmailStore(env.DB);
  const counts = async (): Promise<EmailCounts> => {
    const [intents, events] = await Promise.all([
      store.intents(),
      store.events(),
    ]);
    return countsFor(intents, events, now());
  };

  if (!parsed.ok) {
    log({ event: 'email-config-invalid', reason: parsed.message });
    return {
      mode: 'refused',
      drainSession: () => Promise.resolve(undefined),
      drainDue: () => Promise.resolve(undefined),
      counts,
    };
  }

  const sender = overrides.sender ?? senderFor(parsed.config);
  if (sender === undefined) return OFF;

  const deps = (): DrainDeps | undefined => {
    try {
      return {
        store,
        ledger: overrides.ledger ?? createD1Ledger(env.DB),
        sender,
        workshop: overrides.workshop ?? oneWorkshop(),
        site: overrides.site ?? siteSchema.parse(site),
        now,
        log,
      };
    } catch (error) {
      log({
        event: 'email-content-invalid',
        reason: describeFailure(error),
      });
      return undefined;
    }
  };

  return {
    mode: parsed.config.mode,
    drainSession: (sessionId) => {
      const ready = deps();
      return ready === undefined
        ? Promise.resolve(undefined)
        : drainSession(ready, sessionId);
    },
    drainDue: () => {
      const ready = deps();
      return ready === undefined ? Promise.resolve(undefined) : drainDue(ready);
    },
    counts,
  };
}
