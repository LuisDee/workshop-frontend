import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  findMailpit,
  linkCheck,
  startMailpit,
  type Mailpit,
} from '../../scripts/lib/mailpit.mjs';
import { formatPrice } from '../../src/lib/price';
import { fakeKey } from '../unit/fake-keys';
import { SITE, WORKSHOP } from '../unit/support/email';
import {
  FROM,
  REPLY_TO,
  bookingEvent,
  buildStack,
  type Stack,
} from './support/stack';

/**
 * The whole path with a real mail catcher: a Stripe-signed event goes to the
 * real webhook handler, the payment lands in a real D1 with the real
 * migrations, the real email runtime posts it to a real Mailpit, and the
 * assertions read the inbox over Mailpit's REST API. Only Stripe and the
 * Cloudflare runtime are absent.
 */

interface Address {
  readonly Name: string;
  readonly Address: string;
}
interface Summary {
  readonly ID: string;
  readonly Subject: string;
  readonly From: Address;
  readonly To: readonly Address[];
}
interface Detail extends Summary {
  readonly Bcc: readonly Address[] | null;
  readonly Cc: readonly Address[] | null;
  readonly ReplyTo: readonly Address[] | null;
  readonly HTML: string;
  readonly Text: string;
}

const { CI } = process.env;
const onCi = CI !== undefined && CI !== '';

let mailpit: Mailpit;
let stack: Stack;
const cleanups: (() => Promise<void>)[] = [];
const signingSecret = fakeKey('whsec_', randomBytes(16).toString('hex'));

beforeAll(async () => {
  mailpit = await startMailpit({ bin: findMailpit() });
  cleanups.push(() => mailpit.stop());
  stack = await buildStack({ mailpitUrl: mailpit.url, signingSecret });
  cleanups.push(() => stack.dispose());
});
afterAll(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});
beforeEach(async () => {
  await stack.db.reset();
  const cleared = await fetch(`${mailpit.url}/api/v1/messages`, {
    method: 'DELETE',
  });
  expect(cleared.status).toBe(200);
});

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${mailpit.url}${path}`);
  expect(response.status, path).toBe(200);
  return (await response.json()) as T;
}
const inbox = async (): Promise<Summary[]> =>
  (await get<{ messages: Summary[] }>('/api/v1/messages')).messages;
const detail = (id: string) => get<Detail>(`/api/v1/message/${id}`);
async function raw(id: string): Promise<string> {
  const response = await fetch(`${mailpit.url}/api/v1/message/${id}/raw`);
  expect(response.status).toBe(200);
  return response.text();
}

async function theOnlyMessage(): Promise<Detail> {
  const messages = await inbox();
  expect(messages).toHaveLength(1);
  return detail(messages[0]?.ID ?? '');
}

const pay = (options: Parameters<typeof bookingEvent>[0]) =>
  stack.deliver(bookingEvent({ amount: WORKSHOP.price, ...options }));

// Written from the content file's own values, with Intl rather than the
// renderer's formatter, so a mistake in the renderer cannot agree with itself.
const lines = (text: string) => text.split(/\r?\n/);
const dateInLosAngeles = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  dateStyle: 'full',
}).format(WORKSHOP.start.epoch * 1000);

describe('one paid booking, one email', () => {
  it('lands in the inbox with the right recipient, subject, sender, both parts and the content file facts', async () => {
    const response = await pay({
      sessionId: 'cs_test_catcher_1',
      name: 'Ana Example',
      email: 'ana@example.com',
    });
    expect(response.status).toBe(200);

    const message = await theOnlyMessage();
    expect(message.To.map((to) => to.Address)).toEqual(['ana@example.com']);
    expect(message.From.Address).toBe(FROM);
    expect(message.ReplyTo?.map((to) => to.Address)).toEqual([REPLY_TO]);
    expect(message.Subject).toBe(`Booking confirmed: ${WORKSHOP.title}`);
    expect(message.Cc ?? []).toEqual([]);
    expect(message.Bcc ?? []).toEqual([]);

    expect(message.HTML).toContain('<html');
    expect(message.Text.length).toBeGreaterThan(0);

    const price = formatPrice(WORKSHOP.price, WORKSHOP.currency);
    const timeZone = WORKSHOP.start.zone;
    expect(timeZone).toBe('America/Los_Angeles');
    for (const part of [message.HTML, message.Text]) {
      expect(part).toContain(WORKSHOP.title);
      expect(part).toContain(WORKSHOP.venue.name);
      expect(part).toContain(WORKSHOP.venue.address);
      expect(part).toContain(price);
      expect(part).toContain(dateInLosAngeles);
      expect(part).toContain('PST');
      expect(part).toContain(SITE.contact.whatsapp);
    }
    expect(lines(message.Text)).toContain(`Paid: ${price}`);
    expect(lines(message.Text)).toContain(`Hi Ana Example,`);
    expect(message.HTML).not.toMatch(/\bundefined\b|\bnull\b|\[object /);
  });

  it('is still one email when Stripe sends the same event again', async () => {
    const event = bookingEvent({
      sessionId: 'cs_test_catcher_2',
      eventId: 'evt_catcher_2',
      amount: WORKSHOP.price,
    });
    expect((await stack.deliver(event)).status).toBe(200);
    expect(await (await stack.deliver(event)).text()).toBe('duplicate');
    expect(await inbox()).toHaveLength(1);
  });

  it('is still one email when a second, different event arrives for the same payment', async () => {
    await pay({ sessionId: 'cs_test_catcher_3', eventId: 'evt_catcher_3a' });
    const second = await pay({
      sessionId: 'cs_test_catcher_3',
      eventId: 'evt_catcher_3b',
      type: 'checkout.session.async_payment_succeeded',
    });
    expect(await second.text()).toBe('inserted');
    expect(await inbox()).toHaveLength(1);
  });

  it('sends one email to each of two buyers', async () => {
    await pay({ sessionId: 'cs_test_catcher_4a', email: 'ana@example.com' });
    await pay({ sessionId: 'cs_test_catcher_4b', email: 'ben@example.com' });
    const to = (await inbox()).flatMap((m) => m.To.map((a) => a.Address));
    expect(to.sort()).toEqual(['ana@example.com', 'ben@example.com']);
  });

  it('logs the session id and never the buyer address', async () => {
    await pay({ sessionId: 'cs_test_catcher_5', email: 'zed@example.com' });
    expect(JSON.stringify(stack.logs)).not.toContain('zed@example.com');
    expect(JSON.stringify(stack.logs)).toContain('cs_test_catcher_5');
  });
});

describe('what the buyer types arrives as text in the real message', () => {
  const longName = 'A'.repeat(5000);
  const arabic = 'مرحبا';
  const hebrew = 'שלום';

  it('keeps HTML out of the markup, in the HTML part and the raw message', async () => {
    const markup = '<img src=x onerror=alert(1)><script>alert(2)</script>';
    await pay({
      sessionId: 'cs_test_hostile_1',
      name: markup,
      instagram: '"><b onmouseover=alert(3)>@x</b>',
    });
    const message = await theOnlyMessage();
    expect(message.HTML).not.toMatch(/<img|<script|<b /i);
    expect(message.HTML).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(message.HTML).toContain('&lt;b onmouseover=alert(3)&gt;');
    expect(message.Text).toContain(markup);
    const header = (await raw(message.ID)).split(/\r?\n\r?\n/)[0] ?? '';
    expect(header).not.toMatch(/<script|onerror/i);
  });

  it('turns a line break plus Bcc into plain words and adds no header', async () => {
    await pay({
      sessionId: 'cs_test_hostile_2',
      name: 'Ana\r\nBcc: evil@example.com\r\n\r\nSubject: free',
      instagram: '@ana\nTo: evil@example.com',
    });
    const message = await theOnlyMessage();
    expect(message.To.map((to) => to.Address)).toEqual(['ana@example.com']);
    expect(message.Bcc ?? []).toEqual([]);
    expect(message.Cc ?? []).toEqual([]);
    expect(message.Subject).toBe(`Booking confirmed: ${WORKSHOP.title}`);
    expect(lines(message.Text)).toContain(
      'Hi Ana Bcc: evil@example.com Subject: free,',
    );
    expect(lines(message.Text)).toContain(
      'Your Instagram: @ana To: evil@example.com',
    );

    const source = await raw(message.ID);
    const header = source.split(/\r?\n\r?\n/)[0] ?? '';
    expect(header).not.toMatch(/^bcc:/im);
    expect(header).not.toContain('evil@example.com');
    expect(header.match(/^to:/gim)).toHaveLength(1);
  });

  it('cuts a 5000 character name to 80 characters', async () => {
    await pay({ sessionId: 'cs_test_hostile_3', name: longName });
    const message = await theOnlyMessage();
    expect(message.Text).not.toContain('A'.repeat(81));
    expect(message.Text).toContain(`Hi ${'A'.repeat(80)},`);
    expect(message.HTML).not.toContain('A'.repeat(81));
    expect(message.Subject).not.toContain('AAAA');
  });

  it('keeps right-to-left text whole, in an isolated span, as UTF-8', async () => {
    const name = `${arabic} ${hebrew}`;
    await pay({ sessionId: 'cs_test_hostile_4', name });
    const message = await theOnlyMessage();
    expect(message.HTML).toContain(
      `<span dir="auto" style="unicode-bidi:isolate">${name}</span>`,
    );
    expect(message.Text).toContain(`Hi ${name},`);
    expect(message.Subject).not.toContain(arabic);
  });
});

interface LinkResult {
  readonly URL: string;
  readonly StatusCode: number;
  readonly Status: string;
}
interface LinkCheck {
  readonly Errors: number;
  readonly Links: readonly LinkResult[];
}
interface HtmlCheck {
  readonly Warnings: readonly {
    readonly Slug: string;
    readonly Title: string;
    readonly Category: string;
  }[];
  readonly Total: {
    readonly Nodes: number;
    readonly Tests: number;
    readonly Supported: number;
    readonly Partial: number;
    readonly Unsupported: number;
  };
}

/**
 * Mailpit's link-check answers one row per link with an HTTP status, or with
 * StatusCode 0 and the network error in Status ("no such host", a timeout)
 * when the request never got an answer.
 *
 * - broken: the host answered that the page is gone or the address is wrong
 *   (404, 410, any other 4xx that is not a bot wall), or Mailpit refused the
 *   address (451) or the host answered 5xx.
 * - walled: 401, 403, 429 or 999. Social sites turn automated requests away
 *   with these. It says nothing about the link, so it does not fail the test.
 * - unreachable: StatusCode 0. The runner could not talk to the host. It is
 *   reported apart from broken. It fails when CI is set (a hosted runner has a
 *   network, so this is a real fault to retry), and prints a warning on a
 *   laptop that is offline.
 * - ok: any 2xx or 3xx. Redirects are not followed.
 */
function classifyLink(link: LinkResult) {
  if (link.StatusCode === 0) return 'unreachable' as const;
  if ([401, 403, 429, 999].includes(link.StatusCode)) return 'walled' as const;
  if (link.StatusCode >= 400) return 'broken' as const;
  return 'ok' as const;
}

describe('the link check tells a gone link from an unreachable host', () => {
  it('calls a link Mailpit refuses broken and a host that does not resolve unreachable', async () => {
    const sent = await fetch(`${mailpit.url}/api/v1/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: { Email: FROM },
        To: [{ Email: 'ana@example.com' }],
        Subject: 'two bad links',
        HTML: '<a href="http://127.0.0.1:9/gone">a</a> <a href="https://no-such-host.invalid/">b</a>',
        Text: 'x',
      }),
    });
    const { ID } = (await sent.json()) as { ID: string };
    const check = await get<LinkCheck>(`/api/v1/message/${ID}/link-check`);
    const kinds = Object.fromEntries(
      check.Links.map((link) => [link.URL, classifyLink(link)]),
    );
    expect(kinds).toEqual({
      'http://127.0.0.1:9/gone': 'broken',
      'https://no-such-host.invalid/': 'unreachable',
    });
  });
});

describe('the message through Mailpit html-check and link-check', () => {
  async function theMessageId(): Promise<string> {
    await pay({ sessionId: 'cs_test_checks_1', name: 'Ana Example' });
    const [only, ...rest] = await inbox();
    expect(rest).toEqual([]);
    return only?.ID ?? '';
  }

  it('links only to the addresses in the site file, all https', async () => {
    const message = await detail(await theMessageId());
    const hrefs = [...message.HTML.matchAll(/href="([^"]*)"/g)].map((match) =>
      (match[1] ?? '').replaceAll('&amp;', '&'),
    );
    const expected = [
      SITE.contact.whatsapp,
      ...SITE.contact.hosts.map((host) => host.instagram),
    ];
    expect(hrefs.sort()).toEqual(expected.sort());
    for (const href of hrefs) expect(new URL(href).protocol).toBe('https:');
  });

  it('html-check parses the message and reports a bounded share of unsupported features', async () => {
    const id = await theMessageId();
    const check = await get<HtmlCheck>(`/api/v1/message/${id}/html-check`);
    expect(check.Total.Tests).toBeGreaterThan(0);
    expect(check.Total.Nodes).toBeGreaterThan(0);
    expect(check.Total.Unsupported).toBeLessThan(MAX_UNSUPPORTED_PERCENT);
  });

  it('link-check finds no broken link', async () => {
    const id = await theMessageId();
    const results = (
      await linkCheck(mailpit.url, id, { attempts: onCi ? 3 : 1 })
    ).Links;
    const expected = [
      SITE.contact.whatsapp,
      ...SITE.contact.hosts.map((host) => host.instagram),
    ];
    expect(results.map((link) => link.URL).sort()).toEqual(expected.sort());

    const by = (kind: ReturnType<typeof classifyLink>) =>
      results.filter((link) => classifyLink(link) === kind);
    expect(by('broken'), 'links the host says are gone').toEqual([]);
    const unreachable = by('unreachable');
    if (!onCi) {
      if (unreachable.length > 0) {
        console.warn(
          `link-check could not reach ${unreachable.map((l) => `${l.URL} (${l.Status})`).join(', ')}; not a failure off CI`,
        );
      }
    } else {
      expect(unreachable, 'links Mailpit could not reach from CI').toEqual([]);
    }
  });
});

// Mailpit's Total.Unsupported is a percentage of the client checks it ran. The
// message measured 0.8 on 2026-12-20 with Mailpit 1.35.1. 5 leaves room for
// updates to the caniemail data and fails when a change to the markup pulls in
// a feature that many mail clients lack.
const MAX_UNSUPPORTED_PERCENT = 5;
