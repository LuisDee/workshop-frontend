import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import type { Row } from '../../src/record/row';
import { bookingNumber, placesTaken } from '../../src/record/derive';
import {
  SCOPE,
  refundEvent,
  rowOf,
  sessionEvent,
  viewIn,
} from './support/record';

const paid = (sessionId: string, created: number, extra = {}) =>
  rowOf(sessionEvent({ sessionId, created, ...extra }));

const stored = (row: Row, storedAt: number): Row => ({ ...row, storedAt });

describe('the place of a booking among the paid bookings', () => {
  it('numbers sessions from 1 in the order their first payment was stored', () => {
    const rows = [
      stored(paid('cs_b', 2000), 20),
      stored(paid('cs_a', 1000), 10),
      stored(paid('cs_c', 3000), 30),
    ];
    expect(bookingNumber(rows, SCOPE, 'cs_a')).toBe(1);
    expect(bookingNumber(rows, SCOPE, 'cs_b')).toBe(2);
    expect(bookingNumber(rows, SCOPE, 'cs_c')).toBe(3);
  });

  it('keeps a number once given when an earlier payment arrives later', () => {
    const b = stored(paid('cs_b', 2000), 10);
    expect(bookingNumber([b], SCOPE, 'cs_b')).toBe(1);
    const a = stored(paid('cs_a', 1000), 20);
    expect(bookingNumber([b, a], SCOPE, 'cs_b')).toBe(1);
    expect(bookingNumber([b, a], SCOPE, 'cs_a')).toBe(2);
  });

  it('counts a session once however many payment events it has', () => {
    const rows = [
      paid('cs_a', 1000),
      paid('cs_a', 1500, { type: 'checkout.session.async_payment_succeeded' }),
      paid('cs_b', 2000),
    ];
    expect(bookingNumber(rows, SCOPE, 'cs_b')).toBe(2);
  });

  it('does not count other products, and has no number for them', () => {
    const rows = [
      paid('cs_lesson', 500, { workshop: 'lesson', paymentLink: null }),
      paid('cs_setup', 600, { mode: 'setup' }),
      paid('cs_a', 1000),
    ];
    expect(bookingNumber(rows, SCOPE, 'cs_a')).toBe(1);
    expect(bookingNumber(rows, SCOPE, 'cs_lesson')).toBeUndefined();
    expect(bookingNumber(rows, SCOPE, 'cs_setup')).toBeUndefined();
    expect(bookingNumber(rows, SCOPE, 'cs_unknown')).toBeUndefined();
  });

  it('does not number a free test booking, and counts only real bookings around it', () => {
    const free = (sessionId: string) =>
      rowOf(
        sessionEvent({
          sessionId,
          paymentStatus: 'no_payment_required',
          paymentIntent: null,
          amount: 0,
        }),
      );
    const rows = [
      stored(paid('cs_a', 1000), 10),
      stored(free('cs_free'), 20),
      stored(paid('cs_b', 3000), 30),
    ];
    expect(bookingNumber(rows, SCOPE, 'cs_a')).toBe(1);
    expect(bookingNumber(rows, SCOPE, 'cs_b')).toBe(2);
    expect(bookingNumber(rows, SCOPE, 'cs_free')).toBeUndefined();
  });

  it('keeps every number after an earlier booking is refunded, while the places drop', () => {
    const rows = [paid('cs_1', 1000), paid('cs_2', 2000), paid('cs_3', 3000)];
    const refunded = [
      ...rows,
      rowOf(refundEvent({ paymentIntent: 'pi_cs_2', created: 3500 })),
      paid('cs_4', 4000),
    ];
    expect(
      ['cs_1', 'cs_2', 'cs_3', 'cs_4'].map((id) =>
        bookingNumber(refunded, SCOPE, id),
      ),
    ).toEqual([1, 2, 3, 4]);
    expect(placesTaken(viewIn(refunded))).toBe(3);
  });

  test.prop(
    [
      fc.uniqueArray(fc.integer({ min: 1, max: 50 }), {
        minLength: 1,
        maxLength: 8,
      }),
      fc.nat(),
    ],
    { numRuns: 100 },
  )('does not depend on the order the rows were read in', (times, shift) => {
    const rows = times.map((time) => paid(`cs_${String(time)}`, 1000 + time));
    const k = shift % rows.length;
    const turned = [...rows.slice(k), ...rows.slice(0, k)];
    const reversed = [...rows].reverse();
    for (const time of times) {
      const id = `cs_${String(time)}`;
      const expected = times.filter((t) => t <= time).length;
      expect(bookingNumber(rows, SCOPE, id)).toBe(expected);
      expect(bookingNumber(reversed, SCOPE, id)).toBe(expected);
      expect(bookingNumber(turned, SCOPE, id)).toBe(expected);
    }
  });
});

describe('places taken now', () => {
  it('drops a refunded place and keeps a part-refunded one', () => {
    const rows = [
      paid('cs_1', 1000),
      paid('cs_2', 2000),
      rowOf(refundEvent({ paymentIntent: 'pi_cs_1', created: 3000 })),
      rowOf(
        refundEvent({ paymentIntent: 'pi_cs_2', amount: 500, created: 3000 }),
      ),
    ];
    expect(placesTaken(viewIn(rows))).toBe(1);
  });
});
