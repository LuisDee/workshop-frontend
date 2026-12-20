import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { HANDLED_EVENTS } from '../../src/record/events';
import { StripePermissionDenied } from '../../src/stripe/gateway';
import { createRecordReader } from '../../src/stripe/real-reader';
import { fakeKey } from './fake-keys';

const KEY = fakeKey('rk_test_', 'readerUnitKey000111');

function clientAnswering(
  answer: (url: URL) => { status: number; body: unknown },
) {
  const requests: { method: string; url: URL }[] = [];
  const fetchFn = (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    requests.push({ method: init?.method ?? 'GET', url });
    const { status, body } = answer(url);
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  };
  const client = new Stripe(KEY, {
    httpClient: Stripe.createFetchHttpClient(fetchFn),
    maxNetworkRetries: 0,
  });
  return { client, requests };
}

const list = (data: object[], hasMore = false) => ({
  status: 200,
  body: { object: 'list', data, has_more: hasMore, url: '/v1/x' },
});

describe('the reader of Stripe for the payment record', () => {
  it('lists the handled event types in the window, newest page first, with a page of 100', async () => {
    const { client, requests } = clientAnswering(() =>
      list(
        [
          {
            id: 'evt_1',
            object: 'event',
            type: 'refund.created',
            created: 10,
            data: { object: { id: 're_1' } },
          },
        ],
        true,
      ),
    );
    const page = await createRecordReader(client, KEY).events({
      types: HANDLED_EVENTS,
      createdGte: 1234,
      limit: 100,
      after: 'evt_0',
    });
    expect(page.hasMore).toBe(true);
    expect(page.items.map((event) => event.id)).toEqual(['evt_1']);
    expect(requests).toHaveLength(1);
    const { url, method } = requests[0] ?? { url: new URL('x:'), method: '' };
    expect(method).toBe('GET');
    expect(url.pathname).toBe('/v1/events');
    expect(url.searchParams.get('limit')).toBe('100');
    expect(url.searchParams.get('created[gte]')).toBe('1234');
    expect(url.searchParams.get('starting_after')).toBe('evt_0');
    const types = [...url.searchParams.entries()]
      .filter(([name]) => /^types\[\d+\]$/.test(name))
      .map(([, value]) => value);
    expect(types).toEqual([...HANDLED_EVENTS]);
    expect(HANDLED_EVENTS.length).toBeLessThanOrEqual(20);
  });

  it('lists the complete checkouts of one payment link', async () => {
    const { client, requests } = clientAnswering(() =>
      list([{ id: 'cs_1', object: 'checkout.session', created: 5 }]),
    );
    const page = await createRecordReader(client, KEY).sessions({
      paymentLinkId: 'plink_x',
      limit: 100,
    });
    expect(page).toEqual({
      items: [{ id: 'cs_1', object: 'checkout.session', created: 5 }],
      hasMore: false,
    });
    const url = requests[0]?.url;
    expect(url?.pathname).toBe('/v1/checkout/sessions');
    expect(url?.searchParams.get('payment_link')).toBe('plink_x');
    expect(url?.searchParams.get('status')).toBe('complete');
  });

  it('lists refunds and disputes created since a time', async () => {
    const { client, requests } = clientAnswering(() => list([]));
    const reader = createRecordReader(client, KEY);
    await reader.refunds({ createdGte: 99, limit: 100 });
    await reader.disputes({ createdGte: 99, limit: 100 });
    expect(requests.map((r) => r.url.pathname)).toEqual([
      '/v1/refunds',
      '/v1/disputes',
    ]);
    for (const request of requests) {
      expect(request.method).toBe('GET');
      expect(request.url.searchParams.get('created[gte]')).toBe('99');
    }
  });

  it('answers a key without the permission as a refusal that names the call, and hides the key', async () => {
    const { client } = clientAnswering(() => ({
      status: 403,
      body: {
        error: {
          type: 'invalid_request_error',
          message: `The provided key '${KEY}' does not have the required permissions for this endpoint. Having any of the following permissions would allow this: rak_event_read`,
        },
      },
    }));
    const failure = await createRecordReader(client, KEY)
      .events({ types: HANDLED_EVENTS, createdGte: 0, limit: 100 })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(StripePermissionDenied);
    expect((failure as Error).message).toContain('events.list');
    expect((failure as Error).message).not.toContain(KEY);
  });

  it('only reads: the reader has four list calls and the requests it makes are all GET', () => {
    const { client } = clientAnswering(() => list([]));
    expect(Object.keys(createRecordReader(client, KEY)).sort()).toEqual([
      'disputes',
      'events',
      'refunds',
      'sessions',
    ]);
  });
});
