import { existsSync, lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { formatPrice } from '../lib/price';
import { renderAttendees, renderUnmatched, toCsv } from './attendees-render';
import { parseStoredRows } from './d1-ledger';
import { inScope, ledgerView } from './derive';
import { RecordUnreadable, type RecordReader } from './reader';
import { isMoneyRow } from './row';

export interface AttendeesWorkshop {
  readonly slug: string;
  readonly label: string;
}

export interface AttendeesDeps {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly workshops: readonly AttendeesWorkshop[];
  readonly createReader: (config: {
    accountId: string;
    databaseId: string;
    token: string;
  }) => RecordReader;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  readonly writeFile: (file: string, data: string, mode: number) => void;
  readonly repoRoot: string;
  readonly homeDir: string;
  readonly now: () => Date;
}

const ENV_NAMES = {
  token: 'CLOUDFLARE_API_TOKEN',
  accountId: 'CLOUDFLARE_ACCOUNT_ID',
  databaseId: 'ATTENDEES_DATABASE_ID',
} as const;

export const CSV_MODE = 0o600;
const EXIT_OK = 0;
const EXIT_CANNOT_ANSWER = 1;
const EXIT_BAD_ARGUMENTS = 2;

interface Parsed {
  readonly slug: string | undefined;
  readonly csv: { readonly path: string | undefined } | undefined;
}

function parseArgs(
  argv: readonly string[],
  slugs: ReadonlySet<string>,
): Parsed | string {
  let slug: string | undefined;
  let csv: Parsed['csv'];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--csv') {
      const next = argv[i + 1];
      const isPath =
        next !== undefined && !next.startsWith('-') && !slugs.has(next);
      csv = { path: isPath ? next : undefined };
      if (isPath) i += 1;
    } else if (arg.startsWith('-')) {
      return `Unknown option ${arg}. Use: npm run attendees [slug] [--csv [path]]`;
    } else if (slug === undefined) {
      slug = arg;
    } else {
      return 'Give one workshop only.';
    }
  }
  return { slug, csv };
}

function nearestExisting(target: string): { real: string; rest: string } {
  let current = target;
  const rest: string[] = [];
  for (;;) {
    try {
      return {
        real: realpathSync.native(current),
        rest: path.join(...rest),
      };
    } catch {
      const parent = path.dirname(current);
      if (parent === current)
        return { real: current, rest: path.join(...rest) };
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
}

function resolvedReal(target: string): string {
  const { real, rest } = nearestExisting(target);
  return path.join(real, rest);
}

export function isInside(file: string, root: string): boolean {
  const relative = path.relative(resolvedReal(root), resolvedReal(file));
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

function inAnyCheckout(file: string): boolean {
  let dir = path.dirname(resolvedReal(file));
  for (;;) {
    if (existsSync(path.join(dir, '.git'))) return true;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

function isSymlink(file: string): boolean {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

function fail(deps: AttendeesDeps, code: number, text: string): number {
  deps.err(text);
  return code;
}

export async function runAttendees(deps: AttendeesDeps): Promise<number> {
  const slugs = deps.workshops.map((workshop) => workshop.slug);
  const listing = `Workshops: ${slugs.join(', ') || 'none'}`;
  const parsed = parseArgs(deps.argv, new Set(slugs));
  if (typeof parsed === 'string') {
    return fail(deps, EXIT_BAD_ARGUMENTS, `${parsed}\n${listing}`);
  }
  const chosen =
    parsed.slug ?? (deps.workshops.length === 1 ? slugs[0] : undefined);
  const workshop = deps.workshops.find((w) => w.slug === chosen);
  if (!workshop) {
    const said =
      parsed.slug === undefined
        ? 'Name the workshop: npm run attendees <slug>.'
        : `No workshop called ${parsed.slug}.`;
    return fail(deps, EXIT_BAD_ARGUMENTS, `${said}\n${listing}`);
  }

  let csvPath: string | undefined;
  if (parsed.csv) {
    const stamp = deps.now().toISOString().slice(0, 16).replace(':', '');
    csvPath = parsed.csv.path
      ? path.resolve(deps.repoRoot, parsed.csv.path)
      : path.join(
          deps.homeDir,
          'Downloads',
          `attendees-${workshop.slug}-${stamp}.csv`,
        );
    if (
      isInside(csvPath, deps.repoRoot) ||
      inAnyCheckout(csvPath) ||
      isSymlink(csvPath)
    ) {
      return fail(
        deps,
        EXIT_BAD_ARGUMENTS,
        'Refused: that file is in a git checkout or is a symbolic link, and buyer names and emails must never reach git. Pick a plain path outside any checkout, or leave the path out.',
      );
    }
  }

  const missing = Object.values(ENV_NAMES).filter((name) => !deps.env[name]);
  if (missing.length > 0) {
    return fail(
      deps,
      EXIT_CANNOT_ANSWER,
      `Cannot read the record. Missing in .env: ${missing.join(', ')}. See docs/handover/after-a-sale.md, "Set up once".`,
    );
  }
  const config = {
    accountId: deps.env[ENV_NAMES.accountId] ?? '',
    databaseId: deps.env[ENV_NAMES.databaseId] ?? '',
    token: deps.env[ENV_NAMES.token] ?? '',
  };

  let entries;
  try {
    entries = parseStoredRows(await deps.createReader(config).selectRows());
  } catch (error) {
    if (error instanceof RecordUnreadable) {
      return fail(deps, EXIT_CANNOT_ANSWER, error.message);
    }
    return fail(
      deps,
      EXIT_CANNOT_ANSWER,
      'The record has rows this command does not read. Update the repository and try again.',
    );
  }

  // The counts are of payment rows. An email edit only changes an address shown.
  const rows = entries.filter(isMoneyRow);
  if (rows.length === 0) {
    return fail(
      deps,
      EXIT_CANNOT_ANSWER,
      'The record is empty: nobody has paid, or the webhook has not delivered.',
    );
  }

  const scope = { linkIds: [], workshop: workshop.label };
  const view = ledgerView(entries, scope);
  const currencies = new Map(rows.map((row) => [row.objectId, row.currency]));
  const options = {
    slug: workshop.slug,
    label: workshop.label,
    databaseId: config.databaseId,
    rowCount: rows.length,
    newestStoredAt: Math.max(...rows.map((row) => row.storedAt)),
    rowsOfOtherProducts: rows.filter(
      (row) =>
        (row.kind === 'payment' || row.kind === 'payment_failed') &&
        !inScope(row, scope),
    ).length,
    formatMoney: formatPrice,
    currencyOfObject: (objectId: string) => currencies.get(objectId) ?? 'usd',
  };

  if (view.attendees.length === 0 && view.testBookings.length === 0) {
    deps.out(renderUnmatched(view.unmatched, options).join('\n'));
    return fail(
      deps,
      EXIT_CANNOT_ANSWER,
      `The record has ${String(rows.length)} rows and none is a place for ${workshop.slug}. ${String(options.rowsOfOtherProducts)} are payments for other products.`,
    );
  }

  deps.out(renderAttendees(view, options));
  if (csvPath !== undefined) {
    try {
      deps.writeFile(csvPath, toCsv(view.attendees), CSV_MODE);
    } catch {
      return fail(
        deps,
        EXIT_CANNOT_ANSWER,
        `Could not write ${csvPath}. The folder must exist and the file must not exist yet. The command never overwrites a file.`,
      );
    }
    deps.out(`CSV written to ${csvPath}. Never put it in the repository.`);
  }
  return EXIT_OK;
}
