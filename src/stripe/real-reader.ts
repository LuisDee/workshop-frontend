import Stripe from 'stripe';
import { redactKey } from '../env/guard';
import type {
  ListedObject,
  Page,
  StripeRecordReader,
} from '../record/reconcile';
import { createStripeClient } from './real';
import { StripePermissionDenied } from './gateway';

export const RECORD_TIMEOUT_MS = 4000;

type RecordClient = Pick<
  Stripe,
  'events' | 'checkout' | 'refunds' | 'disputes'
>;

const plain = (items: readonly object[]): ListedObject[] =>
  items.map((item) => ({ ...item }) as ListedObject);

/**
 * Reads only: four list calls and nothing that writes. Each needs one
 * permission on a restricted key (see `docs/decisions/payment-record.md`).
 */
export function createRecordReader(
  client: RecordClient,
  key: string,
): StripeRecordReader {
  const redact = (text: string) => text.replaceAll(key, redactKey(key));

  async function call<T>(name: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const message = redact(
        error instanceof Error ? error.message : String(error),
      );
      if (error instanceof Stripe.errors.StripePermissionError) {
        throw new StripePermissionDenied(name, message);
      }
      throw new Error(`Stripe ${name} failed: ${message}`, { cause: error });
    }
  }

  return {
    events: (query) =>
      call('events.list', async () => {
        const result = await client.events.list({
          types: [...query.types],
          created: { gte: query.createdGte },
          limit: query.limit,
          ...(query.after === undefined ? {} : { starting_after: query.after }),
        });
        return {
          items: result.data,
          hasMore: result.has_more,
        } satisfies Page<Stripe.Event>;
      }),
    sessions: (query) =>
      call('checkout.sessions.list', async () => {
        const result = await client.checkout.sessions.list({
          payment_link: query.paymentLinkId,
          status: 'complete',
          limit: query.limit,
          ...(query.after === undefined ? {} : { starting_after: query.after }),
        });
        return { items: plain(result.data), hasMore: result.has_more };
      }),
    refunds: (query) =>
      call('refunds.list', async () => {
        const result = await client.refunds.list({
          created: { gte: query.createdGte },
          limit: query.limit,
          ...(query.after === undefined ? {} : { starting_after: query.after }),
        });
        return { items: plain(result.data), hasMore: result.has_more };
      }),
    disputes: (query) =>
      call('disputes.list', async () => {
        const result = await client.disputes.list({
          created: { gte: query.createdGte },
          limit: query.limit,
          ...(query.after === undefined ? {} : { starting_after: query.after }),
        });
        return { items: plain(result.data), hasMore: result.has_more };
      }),
  };
}

export function createRealRecordReader(
  key: string,
  apiHost?: string,
): StripeRecordReader {
  const client = createStripeClient(key, apiHost, {
    httpClient: Stripe.createFetchHttpClient(),
    timeout: RECORD_TIMEOUT_MS,
    maxNetworkRetries: 0,
  });
  return createRecordReader(client, key);
}
