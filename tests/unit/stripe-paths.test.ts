import { describe, expect, it } from 'vitest';
import {
  CANCEL_PATH,
  SUCCESS_PATH,
  desiredFrom,
} from '../../src/stripe/desired';
import { BEFORE, workshopWith } from './stripe-support';

describe('the pages Stripe sends a buyer to', () => {
  it('sends a paying buyer to the success path with the session placeholder', () => {
    const { tiers } = desiredFrom(
      workshopWith({}),
      'https://workshop.example/',
      BEFORE,
    );
    expect(tiers.map((t) => t.link.redirectUrl)).toEqual([
      'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
      'https://workshop.example/thanks/?session_id={CHECKOUT_SESSION_ID}',
    ]);
    expect(SUCCESS_PATH).toBe('/thanks/');
  });

  it('names a cancel path that is a different page', () => {
    expect(CANCEL_PATH).toBe('/cancelled/');
  });
});
