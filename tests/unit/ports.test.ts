import { describe, expect, test } from 'vitest';
import { createBooking } from '../../src/booking';
import { createPayments } from '../../src/payments';

const NOT_BUILT = /^not built yet \(task 6\.\d+\)$/;

describe('payments port', () => {
  test('offline gives a local checkout address without error', async () => {
    const payments = createPayments(true);
    expect(payments.describe()).toEqual({ mode: 'offline' });
    await expect(payments.checkoutUrl('heels', 'early')).resolves.toBe(
      '/offline/checkout/heels?tier=early',
    );
    await expect(payments.checkoutUrl('heels', 'standard')).resolves.toBe(
      '/offline/checkout/heels?tier=standard',
    );
  });

  test('each mode names its own availability address', () => {
    expect(createPayments(true).availabilityUrl('heels')).toBe(
      '/offline/availability/heels',
    );
    expect(createPayments(false).availabilityUrl('heels')).toBe(
      '/api/availability/heels',
    );
  });

  test('real without a source of keys says so', async () => {
    const payments = createPayments(false);
    expect(payments.describe()).toEqual({ mode: 'real' });
    await expect(payments.checkoutUrl('heels', 'early')).rejects.toThrow(
      /real mode has no source of keys/,
    );
  });
});

describe('booking port', () => {
  test('offline gives a local booking address without error', async () => {
    const booking = createBooking(true);
    expect(booking.describe()).toEqual({ mode: 'offline' });
    await expect(booking.bookingUrl()).resolves.toBe('/offline/booking');
  });

  test('real says it is not built yet', async () => {
    const booking = createBooking(false);
    expect(booking.describe()).toEqual({ mode: 'real' });
    await expect(booking.bookingUrl()).rejects.toThrow(NOT_BUILT);
  });
});
