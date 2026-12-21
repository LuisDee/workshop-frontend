import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cleanBuyerText,
  escapeHtml,
  renderConfirmation,
} from '../../src/email/render';
import { ordinalSuffix } from '../../src/email/when-parts';
import { workshopSchema, type Workshop } from '../../src/lib/content-schema';
import { formatPrice } from '../../src/lib/price';
import type { PaymentRow } from '../../src/record/row';
import { rowOf, sessionEvent } from './support/record';
import { SITE, WORKSHOP, bookingEvent } from './support/email';

function payment(
  overrides: Partial<{
    name: string | null;
    instagram: string | null;
    amount: number;
  }> = {},
): PaymentRow {
  const row = rowOf(
    bookingEvent({
      sessionId: 'cs_test_render',
      eventId: 'evt_render',
      name: 'name' in overrides ? overrides.name : 'Ana Dancer',
      instagram: 'instagram' in overrides ? overrides.instagram : '@ana.dances',
      email: 'ana@example.com',
      amount: overrides.amount ?? WORKSHOP.price,
    }),
  );
  if (row.kind !== 'payment') throw new Error('expected a payment row');
  return row;
}

const render = (row: PaymentRow = payment(), workshop: Workshop = WORKSHOP) =>
  renderConfirmation({ workshop, site: SITE, payment: row });

const STREET_ADDRESS = '135 N Victory Blvd, Burbank, CA 91502';

const workshopWith = (changes: Record<string, unknown>): Workshop =>
  workshopSchema.parse({
    ...(JSON.parse(
      readFileSync(
        new URL(
          '../../src/content/workshops/beginner-heels-workshop.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as Record<string, unknown>),
    ...changes,
  });

const PENDING_ADDRESS = workshopWith({
  venue: {
    name: WORKSHOP.venue.name,
    city: 'Burbank',
    address: 'to be confirmed',
  },
});

const WITH_ADDRESS = workshopWith({
  venue: {
    name: WORKSHOP.venue.name,
    city: 'Burbank',
    address: STREET_ADDRESS,
  },
});

const PRESENTATION_TABLES = 5;

const seen = (html: string): string =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');

describe('the confirmation message, for a made-up buyer', () => {
  it('has the same HTML as the snapshot', async () => {
    await expect(render().html).toMatchFileSnapshot(
      './__snapshots__/email-confirmation-html.snap',
    );
  });

  it('has the same plain text as the snapshot', async () => {
    await expect(render().text).toMatchFileSnapshot(
      './__snapshots__/email-confirmation-text.snap',
    );
  });

  it('has the same HTML as the snapshot once the street address is known', async () => {
    await expect(render(payment(), WITH_ADDRESS).html).toMatchFileSnapshot(
      './__snapshots__/email-confirmation-html-with-address.snap',
    );
  });

  it('has the same plain text as the snapshot once the street address is known', async () => {
    await expect(render(payment(), WITH_ADDRESS).text).toMatchFileSnapshot(
      './__snapshots__/email-confirmation-text-with-address.snap',
    );
  });
});

describe('the venue address in the message', () => {
  it('is the street address the owner gave, in both parts', () => {
    const { html, text } = render();
    expect(html).toContain('135 N Victory Blvd, Burbank, CA 91502');
    expect(text).toContain('Address: 135 N Victory Blvd, Burbank, CA 91502');
  });
});

describe('the facts in the message', () => {
  const { subject, html, text } = render();
  const row = payment();
  const facts: (readonly [string, string])[] = [
    ['the title', WORKSHOP.title],
    ['the time with the zone', '1pm \u2013 5pm PST'],
    ['the venue name', WORKSHOP.venue.name],
    ['the address line as the file says it', WORKSHOP.venue.address],
    ['what was paid', formatPrice(row.amount, row.currency.toUpperCase())],
    ...SITE.contact.hosts.flatMap((host): (readonly [string, string])[] => [
      [`${host.name}'s Instagram link`, host.instagram],
      [`${host.name}'s name`, host.name],
    ]),
    ...WORKSHOP.hosts.map((host): readonly [string, string] => [
      `host ${host}`,
      host,
    ]),
  ];

  it.each(facts)(
    'has %s, as the content file gives it, in both parts',
    (_name, value) => {
      expect(html).toContain(escapeHtml(value));
      expect(text).toContain(value);
    },
  );

  it('has the date with its ordinal in both parts', () => {
    expect(seen(html)).toContain('Saturday, January 23rd, 2027');
    expect(text).toContain('Date: Saturday, January 23rd, 2027');
  });

  it('names the zone inside the When line, with no row of its own', () => {
    expect(html).not.toContain('Times shown in');
    expect(text).not.toContain('Times shown in');
    expect(text).not.toContain(WORKSHOP.start.zone);
  });

  it('signs off with the hosts, not the site name', () => {
    expect(text).toContain('With love,\nDeja & Steph\n');
    expect(html).toContain('>Deja &amp; Steph</div>');
    expect(text.split('\n')).not.toContain(SITE.name);
  });

  it('names the amount from the payment row, not from the price in the content file', () => {
    const other = render(payment({ amount: 12345 }));
    expect(other.html).toContain(formatPrice(12345, 'USD'));
    expect(other.text).toContain(formatPrice(12345, 'USD'));
    expect(other.text).not.toContain(formatPrice(row.amount, 'USD'));
  });

  it('has the subject Steph asked for, with the title from the content file', () => {
    expect(subject).toBe(`You're in! ${WORKSHOP.title}`);
    expect(subject).toBe("You're in! Beginner Heels Workshop");
  });

  it('puts the title in the subject and no buyer text', () => {
    expect(subject).toContain(WORKSHOP.title);
    const hostile = render(
      payment({ name: 'Zed Mallory', instagram: '@zed.mallory' }),
    );
    expect(hostile.subject).toBe(subject);
    expect(hostile.subject).not.toMatch(/zed|mallory/i);
  });
});

describe('what the message does not carry', () => {
  const { html, text } = render();

  it('has no remote image and no script', () => {
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/url\(/i);
  });

  it('has the colour-scheme hint and a hidden preheader', () => {
    expect(html).toContain('<meta name="color-scheme" content="dark">');
    expect(html).toMatch(/display:none;max-height:0;overflow:hidden/);
  });

  it("links only to the site file, the Apple Maps address and Steph's font stylesheet", () => {
    const { html: known, text: knownText } = render(payment(), WITH_ADDRESS);
    const hrefs = [...known.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs.sort()).toEqual(
      [
        ...SITE.contact.hosts.map((host) => host.instagram),
        'https://maps.apple.com/?q=135+N+Victory+Blvd%2C+Burbank%2C+CA+91502',
        'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600&display=swap',
      ].sort(),
    );
    expect(
      [...knownText.matchAll(/https?:\/\/\S+/g)].map((m) => m[0]).sort(),
    ).toEqual(
      [
        ...SITE.contact.hosts.map((host) => host.instagram),
        'https://maps.apple.com/?q=135+N+Victory+Blvd%2C+Burbank%2C+CA+91502',
      ].sort(),
    );
    expect(render(payment(), PENDING_ADDRESS).html).not.toContain(
      'maps.apple.com',
    );
  });

  it('offers no WhatsApp route in either part', () => {
    for (const part of [html, text]) {
      expect(part).not.toMatch(/whatsapp|wa\.me/i);
    }
  });
});

describe('text the buyer typed', () => {
  const bodyOf = (name: string | null) => render(payment({ name })).html;

  it('shows a script tag and quotes as text', () => {
    const html = bodyOf('<script>alert("x")</script> O\'Neil & Co');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain(
      'Hi <span dir="auto" style="unicode-bidi:isolate">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</span>!',
    );
    expect(seen(html)).not.toContain('Neil');
  });

  it('shows an attribute break-out as text', () => {
    const html = bodyOf('x"onmouseover="alert(1)><img src=y>');
    expect(html).not.toMatch(/<img\b/);
    expect(html).not.toContain('"onmouseover=');
    expect(html).toContain('x&quot;onmouseover=&quot;alert(1)&gt;&lt;img');
  });

  it('turns a header-injection attempt into one word of text in the body', () => {
    const rendered = render(
      payment({ name: 'Ana\r\nBcc: victim@example.com\r\nSubject: hi' }),
    );
    expect(rendered.subject).not.toMatch(/[\r\n]|Bcc|victim/);
    expect(rendered.html).toContain('Hi <span dir="auto"');
    expect(seen(rendered.html)).toContain('Hi Ana!');
    expect(rendered.text).toContain('\nHi Ana!\n');
    for (const part of [rendered.html, rendered.text]) {
      expect(part).not.toMatch(/Bcc|victim/);
    }
  });

  it('turns every control character into a space', () => {
    expect(cleanBuyerText('a\tb\u0000c\u0085d\u2028e\u007ff')).toBe(
      'a b c d e f',
    );
  });

  it('cuts a 5000 character first name at 80 characters', () => {
    const html = bodyOf('x'.repeat(5000));
    expect(html).toContain(`>${'x'.repeat(80)}</span>`);
    expect(html).not.toContain('x'.repeat(81));
    expect(html.length).toBeLessThan(30_000);
  });

  it('cuts on a code point boundary, so a pair is never split', () => {
    const cut = cleanBuyerText('\u{1d11e}'.repeat(100));
    expect(cut).toBe('\u{1d11e}'.repeat(80));
    expect(cut === null ? 0 : Array.from(cut).length).toBe(80);
    expect(cut?.isWellFormed()).toBe(true);
  });

  it('keeps right-to-left text, in an isolated span that picks its own direction', () => {
    const html = bodyOf('\u0645\u0631\u062d\u0628\u0627 Ana');
    expect(html).toContain(
      'Hi <span dir="auto" style="unicode-bidi:isolate">\u0645\u0631\u062d\u0628\u0627</span>!',
    );
  });

  it('drops bidi override controls that would reorder the text around the span', () => {
    expect(cleanBuyerText('Ana\u202eevil\u2069')).toBe('Anaevil');
  });

  it('greets without a name when the name is null, empty or only controls', () => {
    for (const name of [null, '', ' \r\n\t ']) {
      const rendered = render(payment({ name }));
      expect(rendered.text).toContain('\nHi there!\n');
      expect(rendered.html).toContain('>Hi there!</p>');
    }
  });

  it('does not show the Instagram handle the buyer gave', () => {
    const rendered = render(payment({ instagram: '@ana.dances' }));
    expect(rendered.text).not.toContain('ana.dances');
    expect(rendered.html).not.toContain('ana.dances');
  });

  it('escapes the five characters that matter', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});

describe("Steph's design, filled in from the content file", () => {
  it('greets the first word of the name, in both parts', () => {
    const rendered = render(payment({ name: 'Maya Torres' }));
    expect(seen(rendered.html)).toContain('Hi Maya!');
    expect(seen(rendered.html)).not.toContain('Torres');
    expect(rendered.text).toContain('\nHi Maya!\n');
    expect(rendered.text).not.toContain('Torres');
  });

  it('escapes < and & in the first name', () => {
    const rendered = render(payment({ name: '<b>&Co Smith' }));
    expect(rendered.html).toContain('&lt;b&gt;&amp;Co</span>!');
    expect(rendered.html).not.toContain('<b>&Co');
  });

  it('follows a changed date in both parts', () => {
    const moved = render(
      payment(),
      workshopWith({
        start: { at: '2027-03-02T13:00:00', zone: 'America/Los_Angeles' },
        end: { at: '2027-03-02T17:00:00', zone: 'America/Los_Angeles' },
      }),
    );
    expect(seen(moved.html)).toContain('Tuesday, March 2nd');
    expect(moved.text).toContain('Date: Tuesday, March 2nd, 2027');
    for (const part of [moved.html, moved.text]) {
      expect(part).not.toContain('January');
    }
    expect(moved.html).toContain('Tuesday, March 2<sup');
  });

  it('follows a changed title, venue and time in both parts', () => {
    const other = render(
      payment(),
      workshopWith({
        title: 'Advanced Floorwork Night',
        venue: {
          name: 'Studio Example',
          city: 'Pasadena',
          address: '1 Example Way, Pasadena, CA 91101',
        },
        start: { at: '2027-05-11T18:30:00', zone: 'America/Los_Angeles' },
        end: { at: '2027-05-11T20:00:00', zone: 'America/Los_Angeles' },
      }),
    );
    expect(other.subject).toBe("You're in! Advanced Floorwork Night");
    for (const part of [other.html, other.text]) {
      expect(part).not.toContain('Beginner Heels');
    }
    expect(other.text).toContain('Time: 6:30pm \u2013 8pm PDT');
    expect(other.text).toContain('Location: Studio Example, Pasadena');
    expect(other.text).toContain('Address: 1 Example Way, Pasadena, CA 91101');
    expect(other.text).toContain('Tuesday, May 11th, 2027');
    expect(other.html).toContain('1 Example Way, Pasadena, CA 91101');
  });

  it('writes the ordinal for every day of the month', () => {
    const suffixes = Array.from({ length: 31 }, (_, i) => ordinalSuffix(i + 1));
    expect(suffixes.slice(0, 4)).toEqual(['st', 'nd', 'rd', 'th']);
    expect(suffixes.slice(10, 13)).toEqual(['th', 'th', 'th']);
    expect(suffixes.slice(20, 23)).toEqual(['st', 'nd', 'rd']);
    expect(suffixes[30]).toBe('st');
  });

  it('builds the Apple Maps link from the address, and leaves it out while the address is to be confirmed', () => {
    const known = render(payment(), WITH_ADDRESS);
    const link =
      'https://maps.apple.com/?q=135+N+Victory+Blvd%2C+Burbank%2C+CA+91502';
    expect(known.html).toContain(`<a href="${link}"`);
    expect(known.html).toContain('Open in Apple Maps');
    expect(known.html).toContain(STREET_ADDRESS);
    expect(known.text).toContain(`Map: ${link}`);
    const pending = render(payment(), PENDING_ADDRESS);
    expect(pending.html).not.toContain('Open in Apple Maps');
    expect(pending.text).not.toContain('Map:');
  });

  it('keeps her structure: the same number of presentation tables and her inline styles', () => {
    const { html } = render(payment(), WITH_ADDRESS);
    expect(html.match(/role="presentation"/g)).toHaveLength(
      PRESENTATION_TABLES,
    );
    for (const style of [
      'background:#251d49;border:1px solid #5b4da3;border-top:0;border-radius:0 0 24px 24px;padding:36px 40px 40px 40px',
      'background:#2e2559;border:1px solid #4a3d8f;border-radius:16px',
      'padding:16px 0;border-bottom:1px solid #43377f;font-size:11px;letter-spacing:2px',
      'display:inline-block;background:#e8dcff;color:#251d49',
      "font-family:'Instrument Serif',Georgia,serif;font-style:italic;font-size:32px",
    ]) {
      expect(html).toContain(style);
    }
    expect(html).toContain('.label-col { display:block !important');
    expect(html).toContain('fonts.googleapis.com/css2?family=Instrument+Serif');
    expect(html).not.toMatch(/display:\s*flex|display:\s*grid/);
  });

  it('has her sections in both parts, in her order', () => {
    const { html, text } = render();
    for (const part of [seen(html), text.replace(/\n/g, ' ')]) {
      const at = [
        'Booking confirmed',
        'The details',
        'What to bring',
        'Before you arrive',
        'With love,',
        'Replies to this email are not read',
      ].map((heading) => part.toUpperCase().indexOf(heading.toUpperCase()));
      expect(at).not.toContain(-1);
      expect([...at].sort((x, y) => x - y)).toEqual(at);
    }
  });

  it('carries no email address, mailto link or reply route, and links both Instagram pages', () => {
    for (const part of [render().html, render().text]) {
      expect(part).not.toMatch(/mailto:/i);
      expect(part).not.toMatch(/[^\s@"<>]+@[^\s@"<>]+\.[a-z]{2,}/i);
      expect(part).not.toMatch(/reply-to/i);
      for (const host of SITE.contact.hosts) {
        expect(part).toContain(host.instagram);
      }
    }
    expect(render().text).toContain(
      'Replies to this email are not read. For questions, message Steph or Deja on Instagram.',
    );
  });

  it('says a free test booking is a test and holds no place, in both parts', () => {
    const row = rowOf(
      sessionEvent({
        sessionId: 'cs_free_render',
        paymentStatus: 'no_payment_required',
        paymentIntent: null,
        amount: 0,
        workshop: WORKSHOP.stripeLookupKey,
      }),
    );
    const rendered = render(row as PaymentRow);
    expect(rendered.text).toContain(
      'Booking: Test booking. It holds no place.',
    );
    expect(rendered.html).toContain('Test booking. It holds no place.');
    expect(rendered.html).toContain('This was a test booking.');
    expect(render().text).not.toContain('Test booking');
  });
});
