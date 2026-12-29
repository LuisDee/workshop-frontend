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
import { customerEvent } from '../unit/support/record';
import {
  FROM,
  ORGANISERS,
  REPLY_TO,
  bookingEvent,
  buildStack,
  type Stack,
} from './support/stack';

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

const lines = (text: string) => text.split(/\r?\n/);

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
    expect(message.Subject).toBe(`You're in! ${WORKSHOP.title}`);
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
      expect(part).toContain('PST');
      expect(part).not.toMatch(/whatsapp|wa\.me/i);
    }
    expect(lines(message.Text)).toContain(`Paid: ${price}`);
    expect(message.HTML).toMatch(/January 23<sup[^>]*>rd<\/sup>, 2027/);
    expect(message.Text).toContain('Date: Saturday, January 23rd, 2027');
    expect(lines(message.Text)).toContain('Hi Ana!');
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

describe('an email corrected on the Stripe customer', () => {
  it('sends the same message to the new address, once', async () => {
    await pay({
      sessionId: 'cs_test_corrected',
      customer: 'cus_test_corrected',
      email: 'ana@example.com',
    });
    const edit = customerEvent({
      customerId: 'cus_test_corrected',
      email: 'ana.right@example.com',
      previous: { email: 'ana@example.com' },
      created: Math.floor(Date.now() / 1000),
    });
    expect((await stack.deliver(edit)).status).toBe(200);
    expect(await (await stack.deliver(edit)).text()).toBe('duplicate');

    const messages = await inbox();
    expect(messages.map((m) => m.To.map((to) => to.Address)).sort()).toEqual([
      ['ana.right@example.com'],
      ['ana@example.com'],
    ]);
    const [first, second] = await Promise.all(
      ['ana@example.com', 'ana.right@example.com'].map((address) =>
        detail(messages.find((m) => m.To[0]?.Address === address)?.ID ?? ''),
      ),
    );
    expect(second?.Subject).toBe(first?.Subject);
    expect(second?.Text).toBe(first?.Text);
    expect(second?.HTML).toBe(first?.HTML);
  });
});

describe('what the buyer types arrives as text in the real message', () => {
  const longName = 'A'.repeat(5000);
  const arabic = 'مرحبا';
  const hebrew = 'שלום';

  it('keeps HTML out of the markup, in the HTML part and the raw message', async () => {
    const markup = '<img/src=x/onerror=alert(1)><script>alert(2)</script>';
    await pay({
      sessionId: 'cs_test_hostile_1',
      name: markup,
      instagram: '"><b onmouseover=alert(3)>@x</b>',
    });
    const message = await theOnlyMessage();
    expect(message.HTML).not.toMatch(/<img|<script|<b /i);
    expect(message.HTML).toContain('&lt;img/src=x/onerror=alert(1)&gt;');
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
    expect(message.Subject).toBe(`You're in! ${WORKSHOP.title}`);
    expect(lines(message.Text)).toContain('Hi Ana!');
    expect(message.Text).not.toContain('evil@example.com');
    expect(message.HTML).not.toContain('evil@example.com');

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
    expect(message.Text).toContain(`Hi ${'A'.repeat(80)}!`);
    expect(message.HTML).not.toContain('A'.repeat(81));
    expect(message.Subject).not.toContain('AAAA');
  });

  it('keeps right-to-left text whole, in an isolated span, as UTF-8', async () => {
    const name = `${arabic} ${hebrew}`;
    await pay({ sessionId: 'cs_test_hostile_4', name });
    const message = await theOnlyMessage();
    expect(message.HTML).toContain(
      `<span dir="auto" style="unicode-bidi:isolate">${arabic}</span>`,
    );
    expect(message.Text).toContain(`Hi ${arabic}!`);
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
 * Mailpit's link-check answers StatusCode 0, with the network error in Status,
 * when the request never got an answer.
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

const DESIGN_LINK_PREFIXES = [
  'https://fonts.googleapis.com/',
  'https://maps.apple.com/',
];
const isHostLink = (href: string): boolean =>
  !DESIGN_LINK_PREFIXES.some((prefix) => href.startsWith(prefix));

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
    const expected = SITE.contact.hosts.map((host) => host.instagram);
    expect(hrefs.filter(isHostLink).sort()).toEqual(expected.sort());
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
    const expected = SITE.contact.hosts.map((host) => host.instagram);
    expect(
      results
        .map((link) => link.URL)
        .filter(isHostLink)
        .sort(),
    ).toEqual(expected.sort());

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

const MAX_UNSUPPORTED_PERCENT = 5;

describe('the booking notice to the organisers', () => {
  let organiserStack: Stack;
  beforeAll(async () => {
    organiserStack = await buildStack({
      mailpitUrl: mailpit.url,
      signingSecret,
      organisers: ORGANISERS.join(','),
    });
    cleanups.push(() => organiserStack.dispose());
  });
  beforeEach(async () => {
    await organiserStack.db.reset();
  });

  const payAndDeliver = async (event: ReturnType<typeof bookingEvent>) => {
    expect((await organiserStack.deliver(event)).status).toBe(200);
    return event;
  };
  const messages = async () =>
    Promise.all((await inbox()).map((message) => detail(message.ID)));

  it('gives one paid booking one confirmation to the buyer and one notice to the organisers, and a replay adds nothing', async () => {
    const event = await payAndDeliver(
      bookingEvent({
        sessionId: 'cs_test_notice_1',
        eventId: 'evt_notice_1',
        name: 'Ana Example',
        email: 'ana@example.com',
        instagram: '@ana.example',
        amount: WORKSHOP.price,
      }),
    );
    expect(await (await organiserStack.deliver(event)).text()).toBe(
      'duplicate',
    );

    const all = await messages();
    expect(all).toHaveLength(2);
    const confirmation = all.find((m) => m.Subject.startsWith("You're in!"));
    const notice = all.find((m) => m.Subject.startsWith('Booking 1 of'));
    expect(confirmation?.To.map((to) => to.Address)).toEqual([
      'ana@example.com',
    ]);
    expect(notice?.To.map((to) => to.Address)).toEqual([...ORGANISERS]);
    expect(notice?.Subject).toBe(
      `Booking 1 of ${String(WORKSHOP.capacity)}: ${WORKSHOP.title}`,
    );
    expect(notice?.Cc ?? []).toEqual([]);
    expect(notice?.Bcc ?? []).toEqual([]);
    for (const organiser of ORGANISERS) {
      expect(confirmation?.HTML).not.toContain(organiser);
    }

    const price = formatPrice(WORKSHOP.price, WORKSHOP.currency);
    for (const part of [notice?.HTML ?? '', notice?.Text ?? '']) {
      expect(part).toContain('Ana Example');
      expect(part).toContain('@ana.example');
      expect(part).toContain(price);
      expect(part).toContain(`Booking 1 of ${String(WORKSHOP.capacity)}`);
      expect(part).toContain('1 places taken now');
      expect(part).not.toContain('ana@example.com');
    }
    expect(notice === undefined ? '' : await raw(notice.ID)).not.toContain(
      'ana@example.com',
    );

    await organiserStack.deliver(
      bookingEvent({
        sessionId: 'cs_test_notice_1',
        eventId: 'evt_notice_1b',
        type: 'checkout.session.async_payment_succeeded',
        amount: WORKSHOP.price,
      }),
    );
    expect(await inbox()).toHaveLength(2);
  });

  it('counts the second booking as 2 of C', async () => {
    await payAndDeliver(
      bookingEvent({ sessionId: 'cs_test_notice_a', amount: WORKSHOP.price }),
    );
    await payAndDeliver(
      bookingEvent({ sessionId: 'cs_test_notice_b', amount: WORKSHOP.price }),
    );
    const subjects = (await inbox()).map((m) => m.Subject);
    expect(
      subjects.filter((subject) => subject.startsWith('Booking 2 of')),
    ).toHaveLength(1);
  });

  it('sends no notice when no organiser is set', async () => {
    await pay({ sessionId: 'cs_test_notice_none', amount: WORKSHOP.price });
    const all = await inbox();
    expect(all).toHaveLength(1);
    expect(all[0]?.Subject).toBe(`You're in! ${WORKSHOP.title}`);
  });
});
