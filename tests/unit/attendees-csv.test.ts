import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import { toCsv } from '../../src/record/attendees-render';
import type { Attendee } from '../../src/record/derive';

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const attendee = (overrides: Partial<Attendee> = {}): Attendee => ({
  sessionId: 'cs_test_1',
  name: 'Test Dancer',
  email: 'test.dancer@example.test',
  instagram: '@test.dancer',
  paidAmount: 6500,
  refundedAmount: 2000,
  currency: 'usd',
  link: 'plink_early',
  state: 'part_refunded',
  ...overrides,
});

const FORMULA_START = /^[=+\-@\t\r]/;

const expectedCell = (original: string): string =>
  FORMULA_START.test(original) ? `'${original}` : original;

const body = (csv: string) => parseCsv(csv.slice(1));

describe('the attendee CSV', () => {
  it('has a BOM, a header row, CRLF line ends and plain decimal amounts', () => {
    const csv = toCsv([
      attendee(),
      attendee({
        sessionId: 'cs_test_2',
        paidAmount: 0,
        refundedAmount: 0,
        state: 'failed',
      }),
    ]);
    expect(
      csv.startsWith(
        '\uFEFFname,email,instagram,paid,refunded,currency,state,session_id\r\n',
      ),
    ).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(body(csv)).toEqual([
      [
        'name',
        'email',
        'instagram',
        'paid',
        'refunded',
        'currency',
        'state',
        'session_id',
      ],
      [
        'Test Dancer',
        'test.dancer@example.test',
        "'@test.dancer",
        '65.00',
        '20.00',
        'usd',
        'part_refunded',
        'cs_test_1',
      ],
      [
        'Test Dancer',
        'test.dancer@example.test',
        "'@test.dancer",
        '0.00',
        '0.00',
        'usd',
        'failed',
        'cs_test_2',
      ],
    ]);
  });

  it('writes an empty cell for a missing name, email or handle', () => {
    const rows = body(
      toCsv([attendee({ name: null, email: null, instagram: null })]),
    );
    expect(rows[1]?.slice(0, 3)).toEqual(['', '', '']);
  });

  it('uses the currency exponent for the amount', () => {
    const rows = body(
      toCsv([
        attendee({ currency: 'jpy', paidAmount: 6500, refundedAmount: 0 }),
      ]),
    );
    expect(rows[1]?.[3]).toBe('6500');
  });

  const NAMES = [
    'Smith, Jane',
    'Say "hi" Dancer',
    'Line\nbreak',
    'Carriage\rreturn',
    'Both\r\nends',
    '=SUM(A1:A9)',
    '+1 650 0100',
    '-2+3',
    '@mention',
    '\t=tab',
    '\r=cr',
    'Zoë Müller-Çelik',
    '日本語 ダンサー',
    ',,,',
    '""',
    "'=already quoted",
    '',
  ];

  it.each(NAMES)('round-trips %j', (name) => {
    const rows = body(toCsv([attendee({ name, instagram: name })]));
    expect(rows).toHaveLength(2);
    expect(rows[1]?.[0]).toBe(expectedCell(name));
    expect(rows[1]?.[2]).toBe(expectedCell(name));
    for (const cell of rows.flat())
      expect(FORMULA_START.test(cell)).toBe(false);
  });

  test.prop(
    [
      fc.string({
        unit: fc.constantFrom(
          ',',
          '"',
          '\n',
          '\r',
          '=',
          '+',
          '-',
          '@',
          '\t',
          ' ',
          'a',
          'é',
          "'",
        ),
      }),
      fc.string({ unit: 'binary' }),
    ],
    { numRuns: 300 },
  )(
    'keeps any name in one cell and never lets a cell start a formula',
    (name, other) => {
      const rows = body(toCsv([attendee({ name, email: other })]));
      expect(rows).toHaveLength(2);
      expect(rows[1]).toHaveLength(8);
      expect(rows[1]?.[0]).toBe(expectedCell(name));
      expect(rows[1]?.[1]).toBe(expectedCell(other));
      for (const cell of rows.flat())
        expect(FORMULA_START.test(cell)).toBe(false);
    },
  );
});
