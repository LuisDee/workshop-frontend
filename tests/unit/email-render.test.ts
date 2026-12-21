import { describe, expect, it } from 'vitest';
import {
  cleanBuyerText,
  escapeHtml,
  plainSpaces,
  renderConfirmation,
} from '../../src/email/render';
import { formatPrice } from '../../src/lib/price';
import { formatWhen } from '../../src/lib/when';
import type { PaymentRow } from '../../src/record/row';
import { rowOf } from './support/record';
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

const render = (row: PaymentRow = payment()) =>
  renderConfirmation({ workshop: WORKSHOP, site: SITE, payment: row });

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
    [
      'the date and time with the zone',
      plainSpaces(formatWhen(WORKSHOP.start, WORKSHOP.end)),
    ],
    ['the venue name', WORKSHOP.venue.name],
    ['the address line as the file says it', WORKSHOP.venue.address],
    ['what was paid', formatPrice(row.amount, row.currency.toUpperCase())],
    ...SITE.contact.hosts.flatMap((host): (readonly [string, string])[] => [
      [`${host.name}'s Instagram link`, host.instagram],
      [`${host.name}'s link text`, host.label],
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

  it('names the zone inside the When line, with no row of its own', () => {
    expect(formatWhen(WORKSHOP.start, WORKSHOP.end)).toMatch(/\b[PM]?[SDC]T$/);
    expect(html).not.toContain('Times shown in');
    expect(text).not.toContain('Times shown in');
    expect(text).not.toContain(WORKSHOP.start.zone);
  });

  it('signs off with the hosts, not the site name', () => {
    const hosts = new Intl.ListFormat('en', {
      style: 'long',
      type: 'conjunction',
    }).format(WORKSHOP.hosts);
    expect(text.trimEnd().split('\n').at(-1)).toBe(hosts);
    expect(html).toContain(`<br>${escapeHtml(hosts)}</p>`);
    expect(text.trimEnd().split('\n').at(-1)).not.toBe(SITE.name);
  });

  it('names the amount from the payment row, not from the price in the content file', () => {
    const other = render(payment({ amount: 12345 }));
    expect(other.html).toContain(formatPrice(12345, 'USD'));
    expect(other.text).toContain(formatPrice(12345, 'USD'));
    expect(other.text).not.toContain(formatPrice(row.amount, 'USD'));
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

  it('has the dark-mode and colour-scheme hints and a preheader', () => {
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toMatch(/display:none;max-height:0;overflow:hidden/);
  });

  it('links only to the addresses of the site file', () => {
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs.sort()).toEqual(
      SITE.contact.hosts.map((host) => host.instagram).sort(),
    );
    expect(text).not.toMatch(/https?:\/\/(?!www\.instagram\.com)/);
  });

  it('offers no WhatsApp route in either part', () => {
    for (const part of [html, text]) {
      expect(part).not.toMatch(/whatsapp|wa\.me/i);
    }
  });
});

describe('text the buyer typed', () => {
  const bodyOf = (name: string | null, instagram: string | null = null) =>
    render(payment({ name, instagram })).html;

  it('shows a script tag and quotes as text', () => {
    const html = bodyOf('<script>alert("x")</script> O\'Neil & Co');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; O&#39;Neil &amp; Co',
    );
  });

  it('shows an attribute break-out as text', () => {
    const html = bodyOf('" onmouseover="alert(1)', '"><img src=x onerror=y>');
    expect(html).not.toMatch(/<img\b/);
    expect(html).not.toContain('" onmouseover=');
    expect(html).toContain('&quot; onmouseover=&quot;alert(1)');
  });

  it('turns a header-injection attempt into one line of text in the body', () => {
    const rendered = render(
      payment({ name: 'Ana\r\nBcc: victim@example.com\r\nSubject: hi' }),
    );
    expect(rendered.subject).not.toMatch(/[\r\n]|Bcc|victim/);
    expect(rendered.html).toContain('Hi <span dir="auto"');
    expect(rendered.html).toContain('Ana Bcc: victim@example.com Subject: hi');
    expect(rendered.text).toContain(
      'Hi Ana Bcc: victim@example.com Subject: hi,',
    );
    expect(rendered.text.split('\n')).not.toContain('Bcc: victim@example.com');
  });

  it('turns every control character into a space', () => {
    expect(cleanBuyerText('a\tb\u0000c\u0085d\u2028e\u007ff')).toBe(
      'a b c d e f',
    );
  });

  it('cuts a 5000 character name at 80 characters', () => {
    const html = bodyOf('x'.repeat(5000));
    expect(html).toContain(`>${'x'.repeat(80)}</span>`);
    expect(html).not.toContain('x'.repeat(81));
    expect(html.length).toBeLessThan(20_000);
  });

  it('cuts on a code point boundary, so a pair is never split', () => {
    const cut = cleanBuyerText('\u{1d11e}'.repeat(100));
    expect(cut).toBe('\u{1d11e}'.repeat(80));
    expect(cut === null ? 0 : Array.from(cut).length).toBe(80);
    expect(cut?.isWellFormed()).toBe(true);
  });

  it('keeps right-to-left text, in an isolated span that picks its own direction', () => {
    const html = bodyOf(
      '\u0645\u0631\u062d\u0628\u0627 Ana',
      '@\u05e9\u05dc\u05d5\u05dd',
    );
    expect(html).toContain(
      '<span dir="auto" style="unicode-bidi:isolate">\u0645\u0631\u062d\u0628\u0627 Ana</span>',
    );
    expect(html).toContain(
      '<span dir="auto" style="unicode-bidi:isolate">@\u05e9\u05dc\u05d5\u05dd</span>',
    );
  });

  it('drops bidi override controls that would reorder the text around the span', () => {
    expect(cleanBuyerText('Ana\u202eevil\u2069')).toBe('Anaevil');
  });

  it('greets without a name when the name is null, empty or only controls', () => {
    for (const name of [null, '', ' \r\n\t ']) {
      const rendered = render(payment({ name }));
      expect(rendered.text).toContain('\nHi,\n');
      expect(rendered.html).toContain('>Hi,</p>');
    }
  });

  it('leaves the Instagram line out when the handle is null', () => {
    const rendered = render(payment({ instagram: null }));
    expect(rendered.text).not.toContain('Your Instagram');
    expect(rendered.html).not.toContain('Your Instagram');
  });

  it('shows the Instagram handle as text when there is one', () => {
    const rendered = render(payment({ instagram: '@ana.dances' }));
    expect(rendered.text).toContain('Your Instagram: @ana.dances');
  });

  it('escapes the five characters that matter', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});
