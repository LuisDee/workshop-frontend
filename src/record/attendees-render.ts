import type { Attendee, LedgerView, Unmatched } from './derive';

const UNSAFE = /[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

export const printable = (value: string | null): string =>
  value === null ? '' : value.replace(UNSAFE, ' ');

export interface RenderOptions {
  readonly slug: string;
  readonly label: string;
  readonly databaseId: string;
  readonly rowCount: number;
  readonly newestStoredAt: number | null;
  readonly rowsOfOtherProducts: number;
  readonly formatMoney: (minorUnits: number, currency: string) => string;
  readonly currencyOfObject: (objectId: string) => string;
}

function table(header: readonly string[], rows: readonly string[][]): string[] {
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const line = (cells: readonly string[]) =>
    cells
      .map((cell, column) => cell.padEnd(widths[column] ?? 0))
      .join('  ')
      .trimEnd();
  return [line(header), ...rows.map(line)];
}

function newest(stamp: number | null): string {
  return stamp === null ? 'none' : new Date(stamp).toISOString();
}

export function renderUnmatched(
  unmatched: readonly Unmatched[],
  options: RenderOptions,
): string[] {
  if (unmatched.length === 0) return [];
  return [
    '',
    'MONEY WITH NO PLACE (this is money, NOT a place; nobody here is coming)',
    ...table(
      ['kind', 'amount', 'status', 'object', 'payment intent', 'charge'],
      unmatched.map((row) => [
        row.kind,
        options.formatMoney(row.amount, options.currencyOfObject(row.objectId)),
        printable(row.status),
        printable(row.objectId),
        printable(row.paymentIntent),
        printable(row.chargeId),
      ]),
    ),
  ];
}

export function renderTestBookings(
  testBookings: LedgerView['testBookings'],
): string[] {
  if (testBookings.length === 0) return [];
  return [
    '',
    'TEST BOOKINGS (not counted, they hold no place)',
    ...table(
      ['name', 'email', 'instagram', 'session'],
      testBookings.map((b) => [
        printable(b.name),
        printable(b.email),
        printable(b.instagram),
        printable(b.sessionId),
      ]),
    ),
  ];
}

export function renderAttendees(
  view: LedgerView,
  options: RenderOptions,
): string {
  const { formatMoney } = options;
  const lines = [
    `Workshop: ${options.slug} (${options.label})`,
    `Rows read: ${String(options.rowCount)} (${String(options.rowsOfOtherProducts)} of other products)`,
    `Newest event stored: ${newest(options.newestStoredAt)}`,
    `Database: ${options.databaseId}`,
    `Places: ${String(view.attendees.filter((a) => a.state !== 'failed' && a.state !== 'refunded').length)}`,
    '',
    ...table(
      ['name', 'email', 'instagram', 'paid', 'refunded', 'state', 'session'],
      view.attendees.map((a) => [
        printable(a.name),
        printable(a.email),
        printable(a.instagram),
        formatMoney(a.paidAmount, a.currency),
        formatMoney(a.refundedAmount, a.currency),
        a.state,
        printable(a.sessionId),
      ]),
    ),
    ...renderTestBookings(view.testBookings),
    ...renderUnmatched(view.unmatched, options),
  ];
  return `${lines.join('\n')}\n`;
}

const CSV_HEADER = [
  'name',
  'email',
  'instagram',
  'paid',
  'refunded',
  'currency',
  'state',
  'session_id',
] as const;

const FORMULA_START = /^[=+\-@\t\r]/;

function textCell(value: string | null): string {
  const text = value ?? '';
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function decimal(minorUnits: number, currency: string): string {
  const digits =
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  return (minorUnits / 10 ** digits).toFixed(digits);
}

export function toCsv(attendees: readonly Attendee[]): string {
  const rows = attendees.map((a) => [
    textCell(a.name),
    textCell(a.email),
    textCell(a.instagram),
    decimal(a.paidAmount, a.currency),
    decimal(a.refundedAmount, a.currency),
    textCell(a.currency),
    textCell(a.state),
    textCell(a.sessionId),
  ]);
  return `\uFEFF${[CSV_HEADER.join(','), ...rows.map((r) => r.join(','))].join('\r\n')}\r\n`;
}
