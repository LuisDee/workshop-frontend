import { describe, expect, it, vi } from 'vitest';
import { plainSpaces, renderConfirmation } from '../../src/email/render';
import { rowOf } from './support/record';
import { SITE, WORKSHOP, bookingEvent } from './support/email';

vi.mock('../../src/lib/when', () => ({
  formatWhen: () =>
    'Saturday, January 23, 2027, 12:00\u2009–\u20094:00\u202fPM PST',
}));

const row = rowOf(
  bookingEvent({
    sessionId: 'cs_test_icu',
    eventId: 'evt_icu',
    name: 'Ana Dancer',
    instagram: null,
    email: 'ana@example.com',
    amount: WORKSHOP.price,
  }),
);
if (row.kind !== 'payment') throw new Error('expected a payment row');

describe('the date text does not depend on the ICU version of the runtime', () => {
  const rendered = renderConfirmation({
    workshop: WORKSHOP,
    site: SITE,
    payment: row,
  });

  it('turns a narrow no-break space and a thin space into a plain space', () => {
    expect(plainSpaces('4:00\u202fPM and 12:00\u2009PM')).toBe(
      '4:00 PM and 12:00 PM',
    );
  });

  it.each([
    ['the html', rendered.html],
    ['the text', rendered.text],
    ['the subject', rendered.subject],
  ])('has neither space character in %s', (_name, part) => {
    expect(part).not.toMatch(/[\u202f\u2009]/);
  });

  it('keeps the time readable, from the content file and not from the date formatter', () => {
    expect(rendered.text).toContain('Time: 1pm \u2013 5pm PST');
  });
});
