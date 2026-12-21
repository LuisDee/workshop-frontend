import { vi } from 'vitest';
import type { Ctx } from '../../scripts/lib/sandbox-run/steps.mjs';
import { confirmationSubject } from '../../src/email/render';

export const SITE = 'https://site.test';

export function plan(id: string) {
  return import('../../scripts/lib/sandbox-run/plan.mjs').then((m) => {
    const step = m.PLAN.find((s) => s.id === id);
    if (step === undefined) throw new Error(`no step ${id}`);
    return step;
  });
}

export interface Loc {
  sel: string;
  count(): Promise<number>;
  fill(value?: string): Promise<void>;
  press(): Promise<void>;
  click(): Promise<void>;
  check(): Promise<void>;
  isVisible(): Promise<boolean>;
  innerText(): Promise<string>;
  getAttribute(): Promise<string | null>;
  waitFor(): Promise<void>;
  evaluateAll(): Promise<string[]>;
  first(): Loc;
  filter(): Loc;
}

export function loc(sel: string, over: Partial<Loc> = {}): Loc {
  const self: Loc = {
    sel,
    count: () => Promise.resolve(0),
    fill: () => Promise.resolve(),
    press: () => Promise.resolve(),
    click: () => Promise.resolve(),
    check: () => Promise.resolve(),
    isVisible: () => Promise.resolve(false),
    innerText: () => Promise.resolve(''),
    getAttribute: () => Promise.resolve(null),
    waitFor: () => Promise.resolve(),
    evaluateAll: () => Promise.resolve(['card']),
    first: () => self,
    filter: () => self,
    ...over,
  };
  return self;
}

export interface PageOptions {
  body?: string;
  total?: string;
  href?: string | null;
  sessionUrl?: string;
  hasInstagram?: boolean;
  waiverBoxes?: number;
  promoInputVisible?: boolean;
  promoLabelVisible?: boolean;
  billingName?: boolean;
}

export function fakePage(o: PageOptions = {}) {
  const used: Loc[] = [];
  const events: string[] = [];
  const page = {
    used,
    events,
    goto: () => Promise.resolve(),
    waitForSelector: () => Promise.resolve(),
    waitForTimeout: (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
      return Promise.resolve();
    },
    waitForURL: () => Promise.resolve(),
    selectOption: () => {
      events.push('selectOption');
      return Promise.resolve();
    },
    fill: (sel: string) => {
      if (sel === 'input[name=billingName]' && o.billingName === false)
        return Promise.reject(new Error(`page.fill: no ${sel}`));
      events.push(`pagefill ${sel}`);
      return Promise.resolve();
    },
    url: () => o.sessionUrl ?? `${SITE}/thanks/?session_id=cs_test_1`,
    frames: () => [
      {
        url: () => '',
        locator: () =>
          loc('body', { innerText: () => Promise.resolve(o.body ?? '') }),
      },
    ],
    getByTestId: (id: string) =>
      loc(id, {
        getAttribute: () =>
          Promise.resolve(
            o.href === undefined ? 'https://buy.stripe.test/x' : o.href,
          ),
      }),
    getByText: (text: unknown) =>
      loc(String(text), {
        waitFor: () => Promise.resolve(),
        isVisible: () => Promise.resolve(o.promoLabelVisible === true),
        click: () => {
          events.push(`click ${String(text)}`);
          return Promise.resolve();
        },
      }),
    getByLabel: () =>
      loc('instagram', {
        count: () => Promise.resolve(o.hasInstagram === false ? 0 : 1),
        isVisible: () => Promise.resolve(o.hasInstagram !== false),
        fill: (value?: string) => {
          events.push(`fill instagram ${String(value)}`);
          return Promise.resolve();
        },
      }),
    getByRole: () =>
      loc('checkbox', { count: () => Promise.resolve(o.waiverBoxes ?? 0) }),
    locator: (sel: string) => {
      const l = loc(sel, {
        isVisible: () =>
          Promise.resolve(
            sel.includes('promotion') && o.promoInputVisible !== false,
          ),
        fill: () => {
          events.push(`fill ${sel}`);
          return Promise.resolve();
        },
        innerText: () =>
          Promise.resolve(
            sel.includes('line-item-total') ? (o.total ?? '$65.00') : '',
          ),
      });
      used.push(l);
      return l;
    },
  };
  return page;
}

export type FakePage = ReturnType<typeof fakePage>;

export const WORKSHOP = {
  title: 'Rumba Intensive',
  slug: 'rumba',
  stripeLookupKey: 'rumba',
  capacity: 20,
  waiverRequired: false,
  currency: 'USD',
  price: 6500,
  testBooking: { limit: 3 },
  venue: { name: 'The Hall', address: '1 Main St' },
  start: { zone: 'America/Los_Angeles' },
};

export type Stored = Record<string, unknown>;

export function payment(over: Stored = {}): Stored {
  return {
    kind: 'payment',
    sessionId: 'cs_test_1',
    paymentIntent: 'pi_1',
    amount: 6500,
    currency: 'usd',
    status: 'paid',
    buyerEmail: 'delivered+run01@resend.dev',
    buyerName: 'Test Buyer',
    instagram: '@sandbox_run_test',
    test: false,
    ...over,
  };
}

export interface CtxOptions {
  pages?: FakePage[];
  rows?: Stored[];
  outbox?: unknown[];
  mails?: Record<string, unknown>[];
  stripe?: unknown;
  env?: Record<string, string>;
  workshop?: Partial<typeof WORKSHOP>;
}

export function fakeCtx(o: CtxOptions = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
  const pages = [...(o.pages ?? [])];
  const shots: { name: string; mask: Loc[] | undefined }[] = [];
  const rows = o.rows ?? [];
  const env: Record<string, string> = {
    STRIPE_SECRET_KEY: 'x',
    RESEND_API_KEY: 'r',
    SANDBOX_TEST_LINK_ID: 'plink_1',
    ...o.env,
  };
  const fetched: string[] = [];
  const ctx = {
    site: SITE,
    runId: 'run01',
    has: (n: string) => (env[n] ?? '') !== '',
    get: (n: string) => env[n] ?? '',
    redact: (t: string) => t,
    hide: () => undefined,
    workshop: { ...WORKSHOP, ...o.workshop },
    lib: {
      ledgerView: (r: Stored[]) => r,
      placesTaken: (r: Stored[]) =>
        r.filter(
          (x) =>
            x.kind === 'payment' &&
            !r.some(
              (y) => y.kind === 'refund' && y.paymentIntent === x.paymentIntent,
            ),
        ).length,
      bookingNumber: () => 1,
      isTestBooking: (r: Stored) => r.test === true,
      parseStoredRows: (r: unknown[]) => r,
      buildDoorList: () => ({ bookings: [] }),
      saleStateOf: () => 'on-sale',
      priceAt: () => ({ amount: 6500, currency: 'USD', tier: 'standard' }),
      formatPrice: (a: number) => `$${(a / 100).toFixed(2)}`,
      workshopWhen: () => ({
        date: 'Jan 23',
        startTime: '10:00',
        place: 'The Hall',
      }),
      testCouponId: () => 'coupon_1',
      confirmationSubject,
    },
    now: () => new Date(),
    sleep: (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
      return Promise.resolve();
    },
    fetch: (url: string) => {
      fetched.push(url);
      const body = url.includes('/emails/')
        ? { html: '<p>hi</p>' }
        : { data: o.mails ?? [] };
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(body),
      });
    },
    launch: () =>
      Promise.resolve({
        newPage: () => Promise.resolve(pages.shift()),
        close: () => Promise.resolve(),
      }),
    stripe: () => o.stripe,
    reader: { selectRows: () => Promise.resolve([...rows]) },
    outbox: () => Promise.resolve(o.outbox ?? []),
    shot: (_p: unknown, name: string, options: { mask?: Loc[] } = {}) => {
      shots.push({ name, mask: options.mask });
      return Promise.resolve(`shots/${name}.png`);
    },
    save: (file: string) => file,
    state: {} as Record<string, unknown>,
  };
  return { ctx: ctx as unknown as Ctx, shots, rows, fetched, state: ctx.state };
}

export function mail(over: Record<string, unknown> = {}) {
  return {
    id: 'em_1',
    to: ['delivered+run01@resend.dev'],
    subject: confirmationSubject(WORKSHOP),
    created_at: '2027-01-01T00:00:30Z',
    last_event: 'delivered',
    ...over,
  };
}
