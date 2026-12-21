import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fakeCtx,
  fakePage,
  mail,
  payment,
  plan,
  type Stored,
} from './sandbox-run-fakes';

afterEach(() => {
  vi.useRealTimers();
});

describe('step buy', () => {
  it('passes when checkout charges the page price and pays', async () => {
    const { ctx, state } = fakeCtx({ pages: [fakePage(), fakePage()] });
    const out = await (await plan('buy')).run(ctx);
    expect(out.pass).toBe(true);
    expect(state.paid).toMatchObject({ sessionId: 'cs_test_1', amount: 6500 });
  });

  it('fills the card name on the paid path', async () => {
    const page = fakePage();
    const { ctx } = fakeCtx({ pages: [fakePage(), page] });
    await (await plan('buy')).run(ctx);
    expect(page.events).toContain('pagefill input[name=billingName]');
  });

  it('fails loudly when a paid checkout has no card name field', async () => {
    const { ctx, state } = fakeCtx({
      pages: [fakePage(), fakePage({ billingName: false })],
    });
    await expect((await plan('buy')).run(ctx)).rejects.toThrow(/billingName/);
    expect(state.paid).toBeUndefined();
  });

  it('masks the email and name fields in the checkout screenshot', async () => {
    const { ctx, shots } = fakeCtx({ pages: [fakePage(), fakePage()] });
    await (await plan('buy')).run(ctx);
    const shot = shots.find((s) => s.name === 'checkout-filled');
    const masked = (shot?.mask ?? []).map((m) => m.sel);
    expect(masked).toContain('input[name=email]');
    expect(masked).toContain('input[name=billingName]');
  });

  it('masks the buyer fields in the free checkout screenshot too', async () => {
    const { ctx, shots } = fakeCtx({
      pages: [fakePage({ body: 'Total due today $65.00' })],
      stripe: freeStripe(),
    });
    await (await plan('free-booking')).run(ctx);
    const masked = (
      shots.find((s) => s.name === 'free-checkout')?.mask ?? []
    ).map((m) => m.sel);
    expect(masked).toContain('input[name=email]');
  });

  it('fails, and pays nothing, when checkout shows another total', async () => {
    const { ctx, state } = fakeCtx({
      pages: [fakePage(), fakePage({ total: '$99.00' })],
    });
    const out = await (await plan('buy')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/total due "\$99\.00", expected \$65\.00/);
    expect(state.paid).toBeUndefined();
  });

  it('fails when the page has no buy link', async () => {
    const { ctx } = fakeCtx({ pages: [fakePage({ href: null })] });
    const out = await (await plan('buy')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/no buy link/);
  });
});

describe('step record', () => {
  const paid = {
    sessionId: 'cs_test_1',
    email: 'delivered+run01@resend.dev',
    amount: 6500,
    tier: 'standard',
  };

  it('passes when the payment row carries the typed details', async () => {
    const { ctx } = fakeCtx({ rows: [payment()] });
    ctx.state.paid = paid;
    const out = await (await plan('record')).run(ctx);
    expect(out.pass).toBe(true);
    expect(ctx.state.bookingNumber).toBe(1);
  });

  it('fails when the row has another amount and no Instagram', async () => {
    const { ctx } = fakeCtx({
      rows: [payment({ amount: 100, instagram: null })],
    });
    ctx.state.paid = paid;
    const out = await (await plan('record')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/amount 100/);
    expect(out.saw).toMatch(/instagram/);
  });

  it('fails when the webhook never delivers a row', async () => {
    const { ctx } = fakeCtx({ rows: [] });
    ctx.state.paid = paid;
    const out = await (await plan('record')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/webhook did not deliver/);
  });
});

describe('step email', () => {
  const sent = [{ kind: 'confirmation', event: 'sent', seq: 1 }];
  const notice = mail({
    id: 'em_2',
    to: ['org@x.test'],
    subject: 'Booking 1 of 20: Rumba Intensive',
  });
  const start = (ctx: ReturnType<typeof fakeCtx>['ctx']) => {
    ctx.state.paid = {
      sessionId: 'cs_test_1',
      email: 'delivered+run01@resend.dev',
      amount: 6500,
      tier: 'standard',
    };
    ctx.state.buyStartedAt = '2027-01-01T00:00:00Z';
    ctx.state.bookingNumber = 1;
  };

  it('passes when the confirmation is delivered, the outbox row is sent and the notice exists', async () => {
    const { ctx } = fakeCtx({ mails: [mail(), notice], outbox: sent });
    start(ctx);
    const out = await (await plan('email')).run(ctx);
    expect(out.pass).toBe(true);
  });

  it('looks for the subject the site sends, so a mail with another subject does not count', async () => {
    const other = mail({ subject: 'Booking confirmed: Rumba Intensive' });
    const { ctx } = fakeCtx({ mails: [other, notice], outbox: sent });
    start(ctx);
    const out = await (await plan('email')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toContain(
      `no Resend message "You're in! Rumba Intensive" to the buyer`,
    );
  });

  it('fails when the confirmation never reaches the buyer and the outbox row is unsent', async () => {
    const { ctx } = fakeCtx({
      mails: [notice],
      outbox: [{ kind: 'confirmation', event: 'retry', seq: 1 }],
    });
    start(ctx);
    const out = await (await plan('email')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/no Resend message/);
    expect(out.saw).toMatch(/not sent/);
  });

  it('fails when no organiser notice was sent', async () => {
    const { ctx } = fakeCtx({ mails: [mail()], outbox: sent });
    start(ctx);
    const out = await (await plan('email')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/no organiser notice/);
  });
});

function freeStripe() {
  return {
    paymentLinks: {
      retrieve: () =>
        Promise.resolve({ active: true, url: 'https://buy.stripe.test/free' }),
    },
    promotionCodes: {
      list: () => Promise.resolve({ data: [{ code: 'FREECODE' }] }),
    },
  };
}

describe('step free-booking', () => {
  const testNotice = mail({
    id: 'em_3',
    to: ['org@x.test'],
    subject: 'Test booking, holds no place: Rumba Intensive',
    created_at: '2027-01-01T00:01:00Z',
  });

  it('passes when the code zeroes the total and the record holds a test booking', async () => {
    const { ctx } = fakeCtx({
      pages: [fakePage({ body: 'Total due today $0.00' })],
      stripe: freeStripe(),
      rows: [payment({ sessionId: 'cs_test_1', amount: 0, test: true })],
      mails: [testNotice],
      outbox: [{ kind: 'organiser-notice', event: 'sent', seq: 1 }],
    });
    const out = await (await plan('free-booking')).run(ctx);
    expect(out.saw).toMatch(/total \$0\.00/);
    expect(out.pass).toBe(true);
  });

  it('fails when the code leaves the total above zero', async () => {
    const { ctx } = fakeCtx({
      pages: [fakePage({ body: 'Total due today $65.00' })],
      stripe: freeStripe(),
    });
    const out = await (await plan('free-booking')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/did not reach \$0\.00/);
  });

  it('fills the promotion input when it is on the page and never clicks the hidden label', async () => {
    const page = fakePage({
      body: 'Total due today $65.00',
      promoInputVisible: true,
      promoLabelVisible: false,
    });
    const { ctx } = fakeCtx({ pages: [page], stripe: freeStripe() });
    await (await plan('free-booking')).run(ctx);
    expect(page.events.some((e) => e.startsWith('fill input'))).toBe(true);
    expect(page.events.some((e) => /^click .*promotion/.test(e))).toBe(false);
  });

  it('clicks a visible add promotion code control when no input is visible, then fills', async () => {
    const page = fakePage({
      body: 'Total due today $65.00',
      promoInputVisible: false,
      promoLabelVisible: true,
    });
    const { ctx } = fakeCtx({ pages: [page], stripe: freeStripe() });
    await (await plan('free-booking')).run(ctx);
    const click = page.events.findIndex((e) => /^click .*promotion/.test(e));
    const fill = page.events.findIndex((e) => e.startsWith('fill input'));
    expect(click).toBeGreaterThanOrEqual(0);
    expect(fill).toBeGreaterThan(click);
  });

  it('chooses dollars before the code goes in', async () => {
    const page = fakePage({ body: 'Total due today $65.00' });
    const { ctx } = fakeCtx({ pages: [page], stripe: freeStripe() });
    await (await plan('free-booking')).run(ctx);
    const usd = page.events.indexOf('selectOption');
    const fill = page.events.findIndex((e) => e.startsWith('fill input'));
    expect(usd).toBeGreaterThanOrEqual(0);
    expect(fill).toBeGreaterThan(usd);
  });

  it('fails when the total is zero in another currency', async () => {
    const { ctx } = fakeCtx({
      pages: [fakePage({ body: 'Total due today £0.00' })],
      stripe: freeStripe(),
    });
    const out = await (await plan('free-booking')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/did not reach \$0\.00/);
  });

  it('completes on a free checkout that has no card name field, filling email and full name only', async () => {
    const page = fakePage({
      body: 'Total due today $0.00',
      billingName: false,
    });
    const { ctx } = fakeCtx({
      pages: [page],
      stripe: freeStripe(),
      rows: [payment({ sessionId: 'cs_test_1', amount: 0, test: true })],
      mails: [testNotice],
      outbox: [{ kind: 'organiser-notice', event: 'sent', seq: 1 }],
    });
    const out = await (await plan('free-booking')).run(ctx);
    expect(out.pass).toBe(true);
    const filled = page.events.filter((e) => e.startsWith('pagefill'));
    expect(filled).toContain('pagefill input[name=email]');
    expect(filled).toContain('pagefill #individualName');
    expect(filled).not.toContain('pagefill input[name=billingName]');
  });

  it('fills the Instagram field on the zero-total checkout when it is visible', async () => {
    const page = fakePage({ body: 'Total due today $0.00' });
    const { ctx } = fakeCtx({ pages: [page], stripe: freeStripe() });
    await (await plan('free-booking')).run(ctx);
    expect(page.events).toContain('fill instagram @sandbox_run_test');
  });

  it('does not throw or fill when the zero-total checkout has no Instagram field', async () => {
    const page = fakePage({
      body: 'Total due today $0.00',
      hasInstagram: false,
    });
    const { ctx } = fakeCtx({ pages: [page], stripe: freeStripe() });
    await (await plan('free-booking')).run(ctx);
    expect(page.events.some((e) => e.startsWith('fill instagram'))).toBe(false);
  });

  it('fails when a notice with the right subject exists but this session has no sent notice row', async () => {
    const { ctx } = fakeCtx({
      pages: [fakePage({ body: 'Total due today $0.00' })],
      stripe: freeStripe(),
      rows: [payment({ amount: 0, test: true })],
      mails: [testNotice],
      outbox: [],
    });
    const out = await (await plan('free-booking')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/cs_test_1: no organiser-notice outbox row/);
  });

  it('fails when the booking holds a place or is not marked as a test', async () => {
    const { ctx } = fakeCtx({
      pages: [fakePage({ body: 'Total due today $0.00' })],
      stripe: freeStripe(),
      rows: [payment({ amount: 0, test: false })],
      mails: [testNotice],
    });
    const out = await (await plan('free-booking')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/not a test booking/);
  });
});

function refundStripe(rows: Stored[], deliver: boolean) {
  return {
    checkout: {
      sessions: { retrieve: () => Promise.resolve({ payment_intent: 'pi_1' }) },
    },
    refunds: {
      create: () => {
        if (deliver) rows.push({ kind: 'refund', paymentIntent: 'pi_1' });
        return Promise.resolve({ id: 're_1', status: 'succeeded' });
      },
    },
  };
}

describe('step refund', () => {
  const paid = {
    sessionId: 'cs_test_1',
    email: 'e',
    amount: 6500,
    tier: 'standard',
  };

  it('passes when the refund row arrives and places taken drop by one', async () => {
    const rows = [payment()];
    const { ctx } = fakeCtx({ rows, stripe: refundStripe(rows, true) });
    ctx.state.paid = paid;
    const out = await (await plan('refund')).run(ctx);
    expect(out.pass).toBe(true);
    expect(out.saw).toMatch(/1 to 0/);
  });

  it('fails in plain words, with no request id, when the key cannot refund', async () => {
    const rows = [payment()];
    const stripe = refundStripe(rows, false);
    stripe.refunds.create = () =>
      Promise.reject(
        Object.assign(
          new Error(
            'The provided key rk_test_x does not have the required permissions for this endpoint. Request req_abc123',
          ),
          {
            type: 'StripePermissionError',
            statusCode: 403,
            requestId: 'req_abc123',
          },
        ),
      );
    const { ctx } = fakeCtx({ rows, stripe });
    ctx.state.paid = paid;
    const out = await (await plan('refund')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toBe(
      'the key cannot refund: it needs the Charges and Refunds write permission',
    );
    expect(JSON.stringify(out)).not.toMatch(/req_/);
    expect(JSON.stringify(out)).not.toMatch(/rk_/);
  });

  it('fails when the webhook never delivers the refund row', async () => {
    const rows = [payment()];
    const { ctx } = fakeCtx({ rows, stripe: refundStripe(rows, false) });
    ctx.state.paid = paid;
    const out = await (await plan('refund')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/no refund row arrived/);
  });

  it('fails when places taken do not drop', async () => {
    const rows = [
      payment(),
      payment({ sessionId: 'cs_2', paymentIntent: 'pi_2' }),
    ];
    const stripe = refundStripe(rows, false);
    stripe.refunds.create = () => {
      rows.push(
        { kind: 'refund', paymentIntent: 'pi_1' },
        payment({ sessionId: 'cs_3', paymentIntent: 'pi_3' }),
      );
      return Promise.resolve({ id: 're_1', status: 'succeeded' });
    };
    const { ctx } = fakeCtx({ rows, stripe });
    ctx.state.paid = paid;
    const out = await (await plan('refund')).run(ctx);
    expect(out.pass).toBe(false);
    expect(out.saw).toMatch(/places taken went 2 to 2/);
  });
});
