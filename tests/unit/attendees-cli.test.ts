import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createRestReader } from '../../src/record/reader';
import {
  blockNetwork,
  chargeRefundedEvent,
  d1Ledger,
  disputeEvent,
  harness,
  openDatabase,
  refundEvent,
  sessionEvent,
  type TestDatabase,
} from './support/record';
import { FULL_ENV, WORKSHOP, readerOver, run } from './support/attendees';

const stubFetch =
  (stub: () => Response): typeof fetch =>
  () =>
    Promise.resolve(stub());

describe('npm run attendees, against the real record', () => {
  let database: TestDatabase;
  beforeAll(async () => {
    blockNetwork();
    database = await openDatabase();
  }, 60_000);
  afterAll(async () => {
    await database.dispose();
  });
  beforeEach(async () => {
    await database.reset();
  });

  const deliver = async (...events: unknown[]) => {
    const h = harness(d1Ledger(database));
    for (const event of events)
      expect((await h.deliver(event)).status).toBe(200);
  };
  const attendees = (argv: readonly string[] = []) =>
    run(argv, { reader: readerOver(database) });

  it('prints the test bookings heading and exits 0 when the record holds only test bookings', async () => {
    await deliver(
      sessionEvent({
        sessionId: 'cs_free_only',
        paymentStatus: 'no_payment_required',
        amount: 0,
        name: 'Free Dancer',
        email: 'free.dancer@example.test',
      }),
    );
    const { code, out, err } = await attendees();
    expect(code).toBe(0);
    expect(err).toBe('');
    expect(out).toContain('TEST BOOKINGS (not counted, they hold no place)');
    expect(out).toContain('Free Dancer');
  });

  it('lists a paid buyer with every column and exits 0', async () => {
    await deliver(
      sessionEvent({
        sessionId: 'cs_paid',
        name: 'Test Dancer',
        email: 'test.dancer@example.test',
        instagram: '@test.dancer',
      }),
    );
    const { code, out, err } = await attendees();
    expect(code).toBe(0);
    expect(err).toBe('');
    expect(out).toMatch(
      /Test Dancer\s+test\.dancer@example\.test\s+@test\.dancer\s+\$65\.00\s+\$0\.00\s+paid\s+cs_paid/,
    );
    expect(out).toContain('Rows read: 1');
    expect(out).toContain('Database: database-for-tests');
    expect(out).toContain('test-workshop (wk-test)');
  });

  it('shows part refunded, refunded and disputed buyers by state and amount', async () => {
    await deliver(
      sessionEvent({ sessionId: 'cs_a', name: 'Part Refund' }),
      refundEvent({ paymentIntent: 'pi_cs_a', amount: 2000 }),
      sessionEvent({ sessionId: 'cs_b', name: 'Full Refund' }),
      refundEvent({ paymentIntent: 'pi_cs_b', amount: 6500 }),
      sessionEvent({ sessionId: 'cs_c', name: 'Dispute Dancer' }),
      disputeEvent({ paymentIntent: 'pi_cs_c' }),
    );
    const { code, out } = await attendees();
    expect(code).toBe(0);
    expect(out).toMatch(
      /Part Refund .*\$65\.00\s+\$20\.00\s+part_refunded\s+cs_a/,
    );
    expect(out).toMatch(/Full Refund .*\$65\.00\s+\$65\.00\s+refunded\s+cs_b/);
    expect(out).toMatch(/Dispute Dancer .*disputed\s+cs_c/);
  });

  it('counts a twin event once', async () => {
    const first = sessionEvent({ sessionId: 'cs_twin', name: 'Twin Dancer' });
    const twin = sessionEvent({ sessionId: 'cs_twin', name: 'Twin Dancer' });
    await deliver(first, twin);
    const { out } = await attendees();
    expect(out.match(/cs_twin/g)).toHaveLength(1);
    expect(out).toContain('Rows read: 1');
  });

  it('never lists another product as a place', async () => {
    await deliver(
      sessionEvent({ sessionId: 'cs_mine', name: 'Test Dancer' }),
      sessionEvent({
        sessionId: 'cs_lesson',
        name: 'Lesson Buyer',
        paymentLink: 'plink_lesson',
        workshop: 'private-lesson',
      }),
      sessionEvent({
        sessionId: 'cs_setup',
        name: 'Card Saver',
        mode: 'setup',
        paymentStatus: 'no_payment_required',
        paymentIntent: null,
        amount: 0,
        paymentLink: null,
        workshop: null,
      }),
    );
    const { code, out } = await attendees();
    expect(code).toBe(0);
    expect(out).toContain('Test Dancer');
    expect(out).not.toContain('Lesson Buyer');
    expect(out).not.toContain('Card Saver');
    expect(out).toContain('Rows read: 3 (2 of other products)');
    expect(out).toContain('Places: 1');
  });

  it('does not count a failed checkout as a place', async () => {
    await deliver(
      sessionEvent({
        sessionId: 'cs_failed',
        name: 'Test Dancer',
        type: 'checkout.session.async_payment_failed',
        paymentStatus: 'unpaid',
      }),
    );
    const { out } = await attendees();
    expect(out).toContain('failed');
    expect(out).toContain('Places: 0');
  });

  it('prints an unmatched refund in its own block, after the places, as money', async () => {
    await deliver(
      sessionEvent({ sessionId: 'cs_mine', name: 'Test Dancer' }),
      refundEvent({
        refundId: 're_orphan',
        paymentIntent: 'pi_elsewhere',
        amount: 1500,
      }),
      chargeRefundedEvent({
        chargeId: 'ch_orphan',
        paymentIntent: 'pi_elsewhere2',
        amountRefunded: 900,
      }),
    );
    const { code, out } = await attendees();
    expect(code).toBe(0);
    const block = out.indexOf('MONEY WITH NO PLACE');
    expect(block).toBeGreaterThan(out.indexOf('cs_mine'));
    expect(out.slice(block)).toMatch(/NOT a place/);
    expect(out.slice(block)).toContain('re_orphan');
    expect(out.slice(block)).toContain('$15.00');
    expect(out.slice(0, block)).not.toContain('re_orphan');
    expect(out.slice(0, block)).not.toContain('pi_elsewhere');
  });

  it('prints unmatched money even when nobody is a place, and still exits 1', async () => {
    await deliver(
      sessionEvent({
        sessionId: 'cs_lesson',
        paymentLink: 'plink_lesson',
        workshop: 'private-lesson',
      }),
      refundEvent({
        refundId: 're_orphan',
        paymentIntent: 'pi_elsewhere',
        amount: 1500,
      }),
    );
    const { code, out, err } = await attendees();
    expect(code).toBe(1);
    expect(out).toContain('MONEY WITH NO PLACE');
    expect(out).toContain('re_orphan');
    expect(err).toMatch(/2 rows/);
    expect(err).toMatch(/none is a place for test-workshop/);
    expect(err).toMatch(/1 are payments for other products/);
  });

  it('says the record is empty and exits 1, never an empty list', async () => {
    const { code, out, err } = await attendees();
    expect(code).toBe(1);
    expect(out).toBe('');
    expect(err).toMatch(/record is empty/);
    expect(err).toMatch(/webhook has not delivered/);
  });

  it('exits 1 for a record of only other products and says how many', async () => {
    await deliver(
      sessionEvent({
        sessionId: 'cs_l1',
        paymentLink: 'plink_lesson',
        workshop: 'private-lesson',
      }),
      sessionEvent({ sessionId: 'cs_l2', paymentLink: null, workshop: null }),
    );
    const { code, err } = await attendees();
    expect(code).toBe(1);
    expect(err).toMatch(/2 rows and none is a place for test-workshop/);
    expect(err).toMatch(/2 are payments for other products/);
  });

  it('writes no CSV when it exits non-zero', async () => {
    const { code, files } = await run(['--csv'], {
      reader: readerOver(database),
      homeDir: '/nonexistent/home',
    });
    expect(code).toBe(1);
    expect(files.size).toBe(0);
  });

  it('writes the CSV to Downloads outside the repo with mode 0600', async () => {
    await deliver(sessionEvent({ sessionId: 'cs_paid', name: 'Test Dancer' }));
    const { code, files, out } = await run(['--csv'], {
      reader: readerOver(database),
      homeDir: '/nonexistent/home',
      repoRoot: '/nonexistent/repo',
    });
    expect(code).toBe(0);
    const target =
      '/nonexistent/home/Downloads/attendees-test-workshop-2026-12-19T1200.csv';
    expect([...files.keys()]).toEqual([target]);
    expect(files.get(target)?.mode).toBe(0o600);
    expect(files.get(target)?.data.startsWith('\uFEFFname,email')).toBe(true);
    expect(out).toContain(target);
  });

  it('exits 2 for an unknown slug and lists the real ones', async () => {
    const { code, err } = await attendees(['no-such-workshop']);
    expect(code).toBe(2);
    expect(err).toContain('No workshop called no-such-workshop');
    expect(err).toContain('test-workshop');
  });

  it('exits 2 and lists slugs when several workshops exist and none is named', async () => {
    const { code, err } = await run([], {
      reader: readerOver(database),
      workshops: [WORKSHOP, { slug: 'second-workshop', label: 'wk-second' }],
    });
    expect(code).toBe(2);
    expect(err).toContain('test-workshop, second-workshop');
  });

  it('exits 2 for an option it does not know', async () => {
    expect((await attendees(['--delete'])).code).toBe(2);
  });

  it('reads the label of the chosen workshop, not another', async () => {
    await deliver(sessionEvent({ sessionId: 'cs_paid', name: 'Test Dancer' }));
    const second = { slug: 'second-workshop', label: 'wk-second' };
    const { code, err } = await run(['second-workshop'], {
      reader: readerOver(database),
      workshops: [WORKSHOP, second],
    });
    expect(code).toBe(1);
    expect(err).toMatch(/none is a place for second-workshop/);
  });

  it('names every missing variable, exits 1 and opens no reader', async () => {
    const createReader = vi.fn();
    const { code, err } = await run([], {
      reader: readerOver(database),
      env: { CLOUDFLARE_ACCOUNT_ID: 'account-for-tests' },
      createReader,
    });
    expect(code).toBe(1);
    expect(err).toContain('CLOUDFLARE_API_TOKEN');
    expect(err).toContain('ATTENDEES_DATABASE_ID');
    expect(err).not.toContain('CLOUDFLARE_ACCOUNT_ID,');
    expect(createReader).not.toHaveBeenCalled();
  });

  it('treats an empty variable as missing', async () => {
    const { code, err } = await run([], {
      reader: readerOver(database),
      env: { ...FULL_ENV, CLOUDFLARE_API_TOKEN: '' },
    });
    expect(code).toBe(1);
    expect(err).toContain('CLOUDFLARE_API_TOKEN');
  });

  it('exits 1 with "run the migrations" when the hosted record is behind', async () => {
    const stub = vi.fn(() =>
      Response.json(
        {
          success: false,
          errors: [
            { code: 7500, message: 'no such column: workshop: SQLITE_ERROR' },
          ],
          result: [],
        },
        { status: 400 },
      ),
    );
    const { code, err } = await run([], {
      reader: readerOver(database),
      createReader: (config) =>
        createRestReader({ ...config, fetch: stubFetch(stub) }),
    });
    expect(code).toBe(1);
    expect(err).toMatch(/run the migrations: record is behind/i);
    expect(err).not.toContain(FULL_ENV.CLOUDFLARE_API_TOKEN);
  });

  it('exits 1 when Cloudflare refuses the token, without printing it', async () => {
    const stub = vi.fn(() =>
      Response.json({ success: false, errors: [] }, { status: 403 }),
    );
    const { code, err, out } = await run([], {
      reader: readerOver(database),
      createReader: (config) =>
        createRestReader({ ...config, fetch: stubFetch(stub) }),
    });
    expect(code).toBe(1);
    expect(err).toMatch(/D1 Read/);
    expect(err + out).not.toContain(FULL_ENV.CLOUDFLARE_API_TOKEN);
  });

  it('exits 1 on a row it cannot parse', async () => {
    const { code, err } = await run([], {
      reader: { selectRows: () => Promise.resolve([{ nonsense: true }]) },
    });
    expect(code).toBe(1);
    expect(err).toMatch(/does not read/);
  });

  it('never writes: the reader it is given has only selectRows', async () => {
    await deliver(sessionEvent({ sessionId: 'cs_paid' }));
    const before = await d1Ledger(database).all();
    const reader = readerOver(database);
    expect(Object.keys(reader)).toEqual(['selectRows']);
    await run([], { reader });
    expect(await d1Ledger(database).all()).toEqual(before);
  });

  it('strips terminal control sequences from a buyer name', async () => {
    await deliver(
      sessionEvent({
        sessionId: 'cs_esc',
        name: 'Evil\u001b[2J\u001b]0;pwned\u0007 \u009b31mDancer\r\nSecond line',
        instagram: '\u001b[31m@red',
      }),
    );
    const { out } = await attendees();
    const controls = Array.from(out, (char) => char.charCodeAt(0)).filter(
      (code) =>
        (code < 0x20 && code !== 0x0a && code !== 0x09) ||
        (code >= 0x7f && code <= 0x9f),
    );
    expect(controls).toEqual([]);
    expect(out).toContain('Evil');
    expect(
      out.split('\n').filter((line) => line.includes('cs_esc')),
    ).toHaveLength(1);
  });
});
