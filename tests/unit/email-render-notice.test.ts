import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  plainSpaces,
  renderOrganiserNotice,
} from '../../src/email/render';
import { formatPrice } from '../../src/lib/price';
import type { PaymentRow } from '../../src/record/row';
import { NOW_S, rowOf } from './support/record';
import { WORKSHOP, bookingEvent } from './support/email';

const BUYER_EMAIL = 'ana.private@example.com';

function payment(
  overrides: Partial<{
    name: string | null;
    instagram: string | null;
    amount: number;
    created: number;
  }> = {},
): PaymentRow {
  const row = rowOf(
    bookingEvent({
      sessionId: 'cs_test_notice',
      eventId: 'evt_notice',
      name: 'name' in overrides ? overrides.name : 'Ana Dancer',
      instagram: 'instagram' in overrides ? overrides.instagram : '@ana.dances',
      email: BUYER_EMAIL,
      amount: overrides.amount ?? WORKSHOP.price,
      created: overrides.created ?? NOW_S - 10,
    }),
  );
  if (row.kind !== 'payment') throw new Error('expected a payment row');
  return row;
}

const render = (
  row: PaymentRow = payment(),
  bookingNumber = 12,
  placesTaken = 11,
) =>
  renderOrganiserNotice({
    workshop: WORKSHOP,
    payment: row,
    bookingNumber,
    placesTaken,
  });

describe('the organiser notice, for a made-up buyer', () => {
  it('has the same HTML as the snapshot', async () => {
    await expect(render().html).toMatchFileSnapshot(
      './__snapshots__/email-notice-html.snap',
    );
  });

  it('has the same plain text as the snapshot', async () => {
    await expect(render().text).toMatchFileSnapshot(
      './__snapshots__/email-notice-text.snap',
    );
  });
});

describe('what the organisers read', () => {
  const capacity = String(WORKSHOP.capacity);

  it('puts Booking N of C in the subject, from the capacity in the content file', () => {
    expect(render().subject).toBe(
      `Booking 12 of ${capacity}: ${WORKSHOP.title}`,
    );
    expect(render(payment(), 3).subject).toBe(
      `Booking 3 of ${capacity}: ${WORKSHOP.title}`,
    );
  });

  it('says the number, the places taken now, and the facts, in both parts', () => {
    const { html, text } = render();
    const paid = formatPrice(WORKSHOP.price, 'USD');
    for (const part of [html, text]) {
      expect(part).toContain(`Booking 12 of ${capacity}`);
      expect(part).toContain('11 places taken now');
      expect(part).toContain('Ana Dancer');
      expect(part).toContain('@ana.dances');
      expect(part).toContain(paid);
    }
    expect(text).toContain('Ticket: Standard');
    expect(text).toContain('Paid at: ');
  });

  it('reads the time of payment in the workshop zone, with its abbreviation', () => {
    const { text } = render();
    expect(text).toContain(
      plainSpaces('Paid at: Saturday, December 19, 2026 at 3:59 AM PST'),
    );
    expect(text).toMatch(/Paid at: .*(PST|PDT)/);
    expect(text).not.toMatch(/[\u202f\u2009]/);
  });

  it('names the early-bird ticket by the early-bird price, and a standard ticket by the price', () => {
    const early = WORKSHOP.earlyBird?.price ?? WORKSHOP.price;
    expect(render(payment({ amount: early })).text).toContain(
      'Ticket: Early bird',
    );
    expect(render(payment({ amount: WORKSHOP.price })).text).toContain(
      'Ticket: Standard',
    );
    expect(render(payment({ amount: 1234 })).text).toContain(
      'Ticket: Other price',
    );
  });

  it('says not given for a missing name and a missing handle', () => {
    const { html, text } = render(payment({ name: null, instagram: null }));
    expect(text).toContain('Name: not given');
    expect(text).toContain('Instagram: not given');
    expect(html).toContain('not given');
  });

  it('carries no buyer address, no image, no link and no script', () => {
    const { subject, html, text } = render();
    for (const part of [subject, html, text]) {
      expect(part).not.toContain('ana.private');
      expect(part).not.toContain('@example.com');
    }
    expect(html).not.toMatch(/<img|<a |<script|http/i);
    expect(text).not.toMatch(/http/i);
  });

  it('has the same subject for the same booking, whatever the buyer typed', () => {
    const hostile = render(payment({ name: '<b>x</b>\r\nBcc: x@example.com' }));
    expect(hostile.subject).toBe(render().subject);
  });
});

describe('text a stranger typed', () => {
  const hostileName = '<img src=x onerror=alert(1)>"\'&\r\nBcc: x@example.com';
  const hostileHandle = '</td><script>alert(1)</script>\u202e@evil';

  it('is escaped in the HTML and printed as text, with no break or control character', () => {
    const { html, text, subject } = render(
      payment({ name: hostileName, instagram: hostileHandle }),
    );
    expect(html).not.toMatch(/<img|<script/i);
    expect(html).toContain(
      escapeHtml('<img src=x onerror=alert(1)>"\'& Bcc: x@example.com'),
    );
    expect(html).not.toContain('\u202e');
    expect(text).not.toContain('\u202e');
    expect(text).toContain(
      'Name: <img src=x onerror=alert(1)>"\'& Bcc: x@example.com',
    );
    expect(subject).not.toMatch(/[\p{Cc}\u2028\u2029]/u);
    expect(subject).not.toContain('Bcc');
  });

  it('is cut at 80 characters', () => {
    const { html, text } = render(
      payment({ name: 'n'.repeat(5000), instagram: 'h'.repeat(5000) }),
    );
    expect(text).toContain(`Name: ${'n'.repeat(80)}\n`);
    expect(text).toContain(`Instagram: ${'h'.repeat(80)}\n`);
    expect(html).not.toContain('n'.repeat(81));
    expect(html.length).toBeLessThan(20_000);
  });

  it('keeps every line of the text part to one line per fact', () => {
    const { text } = render(payment({ name: 'a\nb\r\nc\u2028d' }));
    expect(text).toContain('Name: a b c d\n');
  });
});
