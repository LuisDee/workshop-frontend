import { describe, expect, it, vi } from 'vitest';
import type { Attendee, LedgerView } from '../../src/record/derive';
import {
  printable,
  renderAttendees,
  renderUnmatched,
  toCsv,
  type RenderOptions,
} from '../../src/record/attendees-render';
import {
  RecordUnreadable,
  assertSelectOnly,
  createRestReader,
} from '../../src/record/reader';

type Stub = (
  url: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

const ok = (results: unknown[]) => ({
  success: true,
  errors: [],
  result: [{ results, success: true, meta: { changed_db: false } }],
});

const answer = (body: unknown, status = 200) =>
  Promise.resolve(Response.json(body, { status }));

function readerWith(stub: Stub) {
  const fetchStub = vi.fn(stub);
  return {
    fetchStub,
    reader: createRestReader({
      accountId: 'acct',
      databaseId: 'db',
      token: 'tok',
      fetch: fetchStub,
    }),
  };
}

async function failureOf(stub: Stub): Promise<RecordUnreadable> {
  const { reader } = readerWith(stub);
  const failure = await reader.selectRows().then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(RecordUnreadable);
  return failure as RecordUnreadable;
}

describe('what the reader refuses to send', () => {
  it('refuses a second statement and says it sends one statement', () => {
    expect(() => {
      assertSelectOnly('SELECT 1; SELECT 2');
    }).toThrow('the record reader sends one statement and no semicolon');
  });

  it('accepts a semicolon or a write word that sits inside a quoted value', () => {
    expect(() => {
      assertSelectOnly("SELECT a FROM t WHERE b = 'x; delete ''y'' drop'");
    }).not.toThrow();
  });

  it('refuses a statement that is not a SELECT or WITH, wherever select appears', () => {
    expect(() => {
      assertSelectOnly('EXPLAIN SELECT 1');
    }).toThrow('the record reader sends only SELECT or WITH');
    expect(() => {
      assertSelectOnly("'a' select 1");
    }).toThrow('the record reader sends only SELECT or WITH');
    expect(() => {
      assertSelectOnly('  with x as (select 1) select * from x');
    }).not.toThrow();
  });

  it('refuses a SELECT that carries a write word and says it writes', () => {
    expect(() => {
      assertSelectOnly('SELECT 1 WHERE (delete)');
    }).toThrow('the record reader sends no statement that writes');
  });
});

describe('how the reader reports an unreadable record', () => {
  it('names the failure RecordUnreadable and carries its reason', async () => {
    const failure = await failureOf(() => answer({}, 401));
    expect(failure.name).toBe('RecordUnreadable');
    expect(failure.reason).toBe('auth');
  });

  it('tells the teacher the token lacks D1 Read on 401 and on 403', async () => {
    for (const status of [401, 403]) {
      const failure = await failureOf(() => answer({}, status));
      expect(failure.message).toBe(
        'Cloudflare refused the API token. It needs the account permission D1 Read.',
      );
    }
  });

  it('tells the teacher the database is missing on 404 and on error code 7404', async () => {
    const byStatus = await failureOf(() => answer({}, 404));
    const byCode = await failureOf(() =>
      answer({ success: false, errors: [{ code: 7404, message: 'x' }] }, 400),
    );
    for (const failure of [byStatus, byCode]) {
      expect(failure.reason).toBe('not-found');
      expect(failure.message).toBe(
        'Cloudflare has no database with that id on that account.',
      );
    }
    const other = await failureOf(() =>
      answer({ success: false, errors: [{ code: 7403, message: 'x' }] }, 400),
    );
    expect(other.reason).toBe('shape');
  });

  it('says the record is behind when messages together name a missing column', async () => {
    const failure = await failureOf(() =>
      answer(
        {
          success: false,
          errors: [{ message: 'no such' }, { message: 'column foo' }],
        },
        400,
      ),
    );
    expect(failure.reason).toBe('behind');
    expect(failure.message).toBe('Run the migrations: record is behind.');
  });

  it('reads 500 and 429 as a network trouble that says the status, and 499 as not', async () => {
    for (const status of [500, 429, 503]) {
      const failure = await failureOf(() => answer({}, status));
      expect(failure.reason).toBe('network');
      expect(failure.message).toBe(
        `Cloudflare answered ${String(status)}. Try again in a minute.`,
      );
    }
    const failure = await failureOf(() => answer({}, 499));
    expect(failure.reason).toBe('shape');
  });

  it('reads a request that cannot reach Cloudflare as a network trouble with advice', async () => {
    const failure = await failureOf(() => Promise.reject(new Error('offline')));
    expect(failure.reason).toBe('network');
    expect(failure.message).toBe(
      'Could not reach Cloudflare. Check the connection and try again.',
    );
  });

  it('reads an answer that is not JSON as a shape failure with the shape message', async () => {
    const failure = await failureOf(() =>
      Promise.resolve(new Response('<html>no</html>', { status: 200 })),
    );
    expect(failure.reason).toBe('shape');
    expect(failure.message).toBe(
      'Cloudflare answered in a shape this command does not read.',
    );
  });

  it('reads a non-JSON 502 as a network trouble', async () => {
    const failure = await failureOf(() =>
      Promise.resolve(new Response('bad gateway', { status: 502 })),
    );
    expect(failure.reason).toBe('network');
  });

  it('reads an answer with no result, an empty result or success false as a shape failure', async () => {
    const bodies = [
      { success: true },
      { success: true, result: [] },
      { ...ok([{ a: 1 }]), success: false },
    ];
    for (const body of bodies) {
      const failure = await failureOf(() => answer(body));
      expect(failure.reason).toBe('shape');
    }
  });

  it('reads a good body on a failed status as a shape failure and returns rows on 200', async () => {
    const failure = await failureOf(() => answer(ok([{ a: 1 }]), 400));
    expect(failure.reason).toBe('shape');
    const { reader } = readerWith(() => answer(ok([{ a: 1 }, { a: 2 }])));
    expect(await reader.selectRows()).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('asks Cloudflare in JSON', async () => {
    const { reader, fetchStub } = readerWith(() => answer(ok([])));
    await reader.selectRows();
    const init = fetchStub.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get('content-type')).toBe(
      'application/json',
    );
  });
});

const money = (minor: number, currency: string) =>
  `${currency.toUpperCase()} ${(minor / 100).toFixed(2)}`;

const options: RenderOptions = {
  slug: 'salsa-night',
  label: 'Salsa Night',
  databaseId: 'db-9',
  rowCount: 12,
  newestStoredAt: Date.UTC(2027, 0, 5, 10, 30, 0),
  rowsOfOtherProducts: 3,
  formatMoney: money,
  currencyOfObject: () => 'usd',
};

const person = (overrides: Partial<Attendee>): Attendee => ({
  sessionId: 'cs_1',
  name: 'Ana',
  email: 'ana@x.test',
  instagram: '@ana',
  paidAmount: 6500,
  refundedAmount: 0,
  currency: 'usd',
  link: 'plink_a',
  state: 'paid',
  ...overrides,
});

describe('the printed attendee list', () => {
  it('prints the header facts, the places and an aligned table, with blanks where a fact is missing', () => {
    const view: LedgerView = {
      attendees: [
        person({}),
        person({
          sessionId: 'cs_2',
          name: null,
          email: 'bo@x.test',
          instagram: null,
          refundedAmount: 6500,
          state: 'refunded',
        }),
      ],
      testBookings: [],
      unmatched: [],
    };
    expect(renderAttendees(view, options)).toBe(
      [
        'Workshop: salsa-night (Salsa Night)',
        'Rows read: 12 (3 of other products)',
        'Newest event stored: 2027-01-05T10:30:00.000Z',
        'Database: db-9',
        'Places: 1',
        '',
        'name  email       instagram  paid       refunded   state     session',
        'Ana   ana@x.test  @ana       USD 65.00  USD 0.00   paid      cs_1',
        '      bo@x.test              USD 65.00  USD 65.00  refunded  cs_2',
        '',
      ].join('\n'),
    );
  });

  it('prints none when no event is stored, and prints an empty list with only its header', () => {
    const text = renderAttendees(
      { attendees: [], testBookings: [], unmatched: [] },
      { ...options, newestStoredAt: null },
    );
    expect(text).toBe(
      [
        'Workshop: salsa-night (Salsa Night)',
        'Rows read: 12 (3 of other products)',
        'Newest event stored: none',
        'Database: db-9',
        'Places: 0',
        '',
        'name  email  instagram  paid  refunded  state  session',
        '',
      ].join('\n'),
    );
  });

  it('counts a place for paid, part refunded and disputed, and none for refunded or failed', () => {
    const states = [
      'paid',
      'part_refunded',
      'disputed',
      'refunded',
      'failed',
    ] as const;
    const view: LedgerView = {
      attendees: states.map((state, index) =>
        person({ sessionId: `cs_${String(index)}`, state }),
      ),
      testBookings: [],
      unmatched: [],
    };
    expect(renderAttendees(view, options)).toContain('\nPlaces: 3\n');
    const onlyGone: LedgerView = {
      attendees: [
        person({ state: 'refunded' }),
        person({ sessionId: 'cs_f', state: 'failed' }),
      ],
      testBookings: [],
      unmatched: [],
    };
    expect(renderAttendees(onlyGone, options)).toContain('\nPlaces: 0\n');
  });

  it('prints the money with no place after the list, apart by a blank line, when there is some', () => {
    const view: LedgerView = {
      attendees: [person({})],
      testBookings: [],
      unmatched: [
        {
          kind: 'refund',
          objectId: 're_1',
          paymentIntent: 'pi_1',
          chargeId: null,
          amount: 2000,
          status: 'succeeded',
        },
      ],
    };
    const text = renderAttendees(view, options);
    expect(
      text.endsWith(
        [
          'name  email       instagram  paid       refunded  state  session',
          'Ana   ana@x.test  @ana       USD 65.00  USD 0.00  paid   cs_1',
          '',
          'MONEY WITH NO PLACE (this is money, NOT a place; nobody here is coming)',
          'kind    amount     status     object  payment intent  charge',
          'refund  USD 20.00  succeeded  re_1    pi_1',
          '',
        ].join('\n'),
      ),
    ).toBe(true);
  });

  it('prints nothing for the money with no place when there is none', () => {
    expect(renderUnmatched([], options)).toEqual([]);
  });

  it('prints each unmatched row with its own currency and blanks for missing ids', () => {
    const lines = renderUnmatched(
      [
        {
          kind: 'dispute',
          objectId: 'dp_1',
          paymentIntent: null,
          chargeId: 'ch_1',
          amount: 100,
          status: 'needs_response',
        },
      ],
      { ...options, currencyOfObject: (id) => (id === 'dp_1' ? 'eur' : 'usd') },
    );
    expect(lines).toEqual([
      '',
      'MONEY WITH NO PLACE (this is money, NOT a place; nobody here is coming)',
      'kind     amount    status          object  payment intent  charge',
      'dispute  EUR 1.00  needs_response  dp_1                    ch_1',
    ]);
  });

  it('shows a control or direction character in a name as a space and keeps other text', () => {
    expect(printable('A\u202eB\nC\u2028D')).toBe('A B C D');
    expect(printable('plain, text')).toBe('plain, text');
    expect(printable(null)).toBe('');
    const text = renderAttendees(
      {
        attendees: [person({ name: 'Eve\u202eX' })],
        testBookings: [],
        unmatched: [],
      },
      options,
    );
    expect(text).toContain('Eve X');
    expect(text).not.toContain('\u202e');
  });
});

describe('the attendee CSV amounts', () => {
  it('writes three decimals for a currency that has three, two for one that has two, none for none', () => {
    const csv = toCsv([
      person({ currency: 'kwd', paidAmount: 1500, refundedAmount: 250 }),
      person({ currency: 'usd', paidAmount: 6500, refundedAmount: 250 }),
      person({ currency: 'jpy', paidAmount: 6500, refundedAmount: 250 }),
    ]);
    const rows = csv.slice(1).split('\r\n');
    expect(rows[1]).toContain(',1.500,0.250,kwd,');
    expect(rows[2]).toContain(',65.00,2.50,usd,');
    expect(rows[3]).toContain(',6500,250,jpy,');
  });
});

describe('test bookings in the attendees printout', () => {
  const options = {
    slug: 'w',
    label: 'w',
    databaseId: 'db',
    rowCount: 3,
    newestStoredAt: null,
    rowsOfOtherProducts: 0,
    formatMoney: (n: number) => String(n),
    currencyOfObject: () => 'usd',
  };
  const person = {
    sessionId: 'cs_paid',
    name: 'Paid Person',
    email: 'p@example.test',
    instagram: null,
    paidAmount: 6500,
    refundedAmount: 0,
    currency: 'usd',
    link: null,
    state: 'paid',
  } as const;

  it('prints them under their own heading, outside the count', () => {
    const out = renderAttendees(
      {
        attendees: [person],
        testBookings: [
          {
            sessionId: 'cs_free',
            name: 'Free Person',
            email: 'f@example.test',
            instagram: null,
            currency: 'usd',
            link: 'plink_test',
          },
        ],
        unmatched: [],
      },
      options,
    );
    expect(out).toContain('Places: 1\n');
    const [counted, test] = out.split(
      'TEST BOOKINGS (not counted, they hold no place)',
    );
    expect(counted).toContain('Paid Person');
    expect(counted).not.toContain('Free Person');
    expect(test).toContain('Free Person');
  });

  it('prints no heading when there are none', () => {
    const out = renderAttendees(
      { attendees: [person], testBookings: [], unmatched: [] },
      options,
    );
    expect(out).not.toContain('TEST BOOKINGS');
  });
});
