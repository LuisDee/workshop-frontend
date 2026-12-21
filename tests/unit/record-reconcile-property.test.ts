import { fc, test } from '@fast-check/vitest';
import { beforeAll, describe, expect } from 'vitest';
import { ledgerView } from '../../src/record/derive';
import { runReconcile } from '../../src/record/reconcile';
import {
  NOW_S,
  SCOPE,
  blockNetwork,
  chargeRefundedEvent,
  harness,
  memoryLedger,
} from './support/record';
import { StrictStripe, emptyWorld, stripeHas } from './support/stripe-reader';

beforeAll(() => {
  blockNetwork();
});

const T = NOW_S - 1000;

describe('any part of the events delivered, then one reconciliation', () => {
  const story = (listedEvents: boolean) => {
    const world = emptyWorld();
    const has = stripeHas(world);
    const events = [
      has.payment({
        sessionId: 'cs_a',
        paymentIntent: 'pi_a',
        amount: 6500,
        created: T,
        listedEvent: listedEvents,
      }),
      has.refund({
        refundId: 're_1',
        paymentIntent: 'pi_a',
        charge: 'ch_a',
        amount: 1000,
        status: 'pending',
        created: T + 10,
        listedEvent: listedEvents,
      }),
      has.refund({
        type: 'refund.updated',
        refundId: 're_1',
        paymentIntent: 'pi_a',
        charge: 'ch_a',
        amount: 1000,
        status: 'succeeded',
        created: T + 15,
        listedEvent: listedEvents,
      }),
      has.refund({
        refundId: 're_2',
        paymentIntent: 'pi_a',
        charge: 'ch_a',
        amount: 5500,
        created: T + 20,
        listedEvent: listedEvents,
      }),
      has.payment({
        sessionId: 'cs_b',
        paymentIntent: 'pi_b',
        email: 'b@example.test',
        created: T + 30,
        listedEvent: listedEvents,
      }),
      has.dispute({
        disputeId: 'dp_b',
        paymentIntent: 'pi_b',
        created: T + 40,
        listedEvent: listedEvents,
      }),
    ];
    const snapshot = chargeRefundedEvent({
      chargeId: 'ch_a',
      paymentIntent: 'pi_a',
      amountRefunded: 6500,
      created: T + 20,
    });
    world.events.push(snapshot);
    return { world, events: [...events, snapshot] };
  };

  test.prop(
    [fc.array(fc.boolean(), { minLength: 7, maxLength: 7 }), fc.boolean()],
    { numRuns: 80 },
  )(
    'ends with the same list of who is coming as when every event was delivered',
    async (delivered, listed) => {
      const { world, events } = story(listed);
      const full = memoryLedger();
      const hookFull = harness(full);
      for (const event of events) await hookFull.deliver(event);
      const partial = memoryLedger();
      const hook = harness(partial);
      const arrived = events.filter((_, index) => delivered[index]);
      for (const event of arrived) await hook.deliver(event);
      const reader = new StrictStripe(world);
      await runReconcile({
        reader,
        ledger: partial,
        runLog: {
          append: () => Promise.resolve(),
          latest: () => Promise.resolve(null),
        },
        scope: SCOPE,
        observedAt: NOW_S,
      });
      expect(reader.violations).toEqual([]);
      expect(ledgerView(partial.rows, SCOPE)).toEqual(
        ledgerView(full.rows, SCOPE),
      );
    },
  );
});
