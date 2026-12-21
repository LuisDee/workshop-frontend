import type { EpochSeconds, Site, Workshop } from '../lib/content-schema';
import { LOCALE } from '../lib/locale';
import { formatPrice } from '../lib/price';
import { formatInstant, formatWhen } from '../lib/when';
import { isTestBooking } from '../record/derive';
import type { PaymentRow } from '../record/row';

export interface RenderInput {
  readonly workshop: Workshop;
  readonly site: Site;
  readonly payment: PaymentRow;
}

export interface RenderedEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

const MAX_BUYER_TEXT = 80;

const INK = '#0b0912';
const NIGHT = '#16102a';
const LILAC = '#cdbcf5';
const WHITE = '#ffffff';

const SERIF = "Georgia, 'Times New Roman', Times, serif";
const SANS =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

const CONTROLS = /[\p{Cc}\u2028\u2029]/gu;
// Embedding, override and isolate controls would reorder text outside the span.
const BIDI_FORMATTING = /[\u202a-\u202e\u2066-\u2069]/g;

export function cleanBuyerText(value: string | null): string | null {
  if (value === null) return null;
  const line = value
    .replace(BIDI_FORMATTING, '')
    .replace(CONTROLS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cut = Array.from(line).slice(0, MAX_BUYER_TEXT).join('').trim();
  return cut === '' ? null : cut;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const isolated = (clean: string): string =>
  `<span dir="auto" style="unicode-bidi:isolate">${escapeHtml(clean)}</span>`;

interface Detail {
  readonly label: string;
  readonly plain: string;
  readonly html: string;
}

const plainDetail = (label: string, value: string): Detail => ({
  label,
  plain: value,
  html: escapeHtml(value),
});

export const plainSpaces = (text: string): string =>
  text.replace(/[\u202f\u2009]/g, ' ');

const whenText = (workshop: Workshop): string =>
  plainSpaces(formatWhen(workshop.start, workshop.end));

const hostList = (hosts: readonly string[]): string =>
  new Intl.ListFormat(LOCALE, { style: 'long', type: 'conjunction' }).format(
    hosts,
  );

function details(input: RenderInput, instagram: string | null): Detail[] {
  const { workshop, payment } = input;
  const when = whenText(workshop);
  const hosts = hostList(workshop.hosts);
  const list: Detail[] = [
    {
      label: 'When',
      plain: when,
      html: escapeHtml(when).replace(/ (\S+)$/, '&nbsp;$1'),
    },
    plainDetail('Where', workshop.venue.name),
    plainDetail('Address', workshop.venue.address),
    plainDetail('Hosts', hosts),
    plainDetail(
      'Paid',
      formatPrice(payment.amount, payment.currency.toUpperCase()),
    ),
  ];
  if (instagram !== null) {
    list.push({
      label: 'Your Instagram',
      plain: instagram,
      html: isolated(instagram),
    });
  }
  return list;
}

const layoutStyle = (): string => `
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  body { margin: 0; padding: 0; }
  a { color: ${NIGHT}; }
  @media (max-width: 480px) {
    .pad { padding-left: 20px !important; padding-right: 20px !important; }
    .label, .value { display: block !important; width: 100% !important; box-sizing: border-box !important; }
  }
  @media (prefers-color-scheme: dark) {
    .outer { background-color: ${INK} !important; }
    .card { background-color: ${NIGHT} !important; }
    .band { background-color: ${INK} !important; }
    .ink { color: ${WHITE} !important; }
    .muted { color: ${LILAC} !important; }
    .rule { border-color: ${LILAC} !important; }
    a { color: ${LILAC} !important; }
  }`;

function detailRow(detail: Detail): string {
  return `<tr>
<td class="label muted rule" valign="top" style="padding:10px 16px 10px 0;border-top:1px solid ${LILAC};font:700 12px/1.4 ${SANS};letter-spacing:.08em;text-transform:uppercase;color:${NIGHT};width:130px;">${escapeHtml(detail.label)}</td>
<td class="value ink rule" valign="top" style="padding:10px 0;border-top:1px solid ${LILAC};font:16px/1.5 ${SANS};color:${INK};">${detail.html}</td>
</tr>`;
}

function contactLinks(site: Site): { label: string; href: string }[] {
  return site.contact.hosts.map((host) => ({
    label: host.label,
    href: host.instagram,
  }));
}

export function renderConfirmation(input: RenderInput): RenderedEmail {
  const { workshop, site, payment } = input;
  const name = cleanBuyerText(payment.buyerName);
  const instagram = cleanBuyerText(payment.instagram);
  const rows = details(input, instagram);
  const links = contactLinks(site);
  const when = whenText(workshop);

  const subject = `Booking confirmed: ${workshop.title}`;
  const testBooking = isTestBooking(payment);
  const preheader = testBooking
    ? `This was a test booking. ${when}.`
    : `Your place is confirmed. ${when}.`;
  const greeting = name === null ? 'Hi,' : `Hi ${name},`;
  const greetingHtml = name === null ? 'Hi,' : `Hi ${isolated(name)},`;
  const intro = testBooking
    ? `This is a test booking. It holds no place at ${workshop.title}.`
    : `Your place at ${workshop.title} is confirmed.`;
  const contactLead = 'Questions? Message us:';
  const signOff = hostList(workshop.hosts);
  const reason = `You are receiving this because you bought a place at ${workshop.title}.`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(subject)}</title>
<style>${layoutStyle()}
</style>
</head>
<body style="margin:0;padding:0;background-color:${LILAC};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader)}${'&nbsp;&zwnj;'.repeat(40)}</div>
<table role="presentation" class="outer" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${LILAC};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:${WHITE};border-radius:20px;">
<tr><td class="band pad" style="background-color:${NIGHT};padding:32px 32px 28px;border-radius:20px 20px 0 0;">
<div style="font:800 12px/1.4 ${SANS};letter-spacing:.14em;text-transform:uppercase;color:${LILAC};">Booking confirmed</div>
<h1 style="margin:10px 0 0;font:700 32px/1.1 ${SERIF};color:${WHITE};">${escapeHtml(workshop.title)}</h1>
</td></tr>
<tr><td class="pad" style="padding:28px 32px 8px;">
<p class="ink" style="margin:0 0 8px;font:17px/1.55 ${SANS};color:${INK};">${greetingHtml}</p>
<p class="ink" style="margin:0 0 20px;font:17px/1.55 ${SANS};color:${INK};">${escapeHtml(intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows.map(detailRow).join('\n')}
</table>
</td></tr>
<tr><td class="pad" style="padding:20px 32px 8px;">
<p class="ink" style="margin:0 0 8px;font:700 16px/1.5 ${SANS};color:${INK};">${escapeHtml(contactLead)}</p>
<p class="ink" style="margin:0;font:16px/1.8 ${SANS};color:${INK};">
${links.map((link) => `<a href="${escapeHtml(link.href)}" style="color:${NIGHT};">${escapeHtml(link.label)}</a>`).join('<br>\n')}
</p>
</td></tr>
<tr><td class="pad" style="padding:24px 32px 32px;">
<p class="muted" style="margin:0;font:13px/1.5 ${SANS};color:${NIGHT};">${escapeHtml(reason)}<br>${escapeHtml(signOff)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;

  const text = [
    workshop.title,
    'Booking confirmed',
    '',
    greeting,
    intro,
    '',
    ...rows.map((row) => `${row.label}: ${row.plain}`),
    '',
    contactLead,
    ...links.map((link) => `${link.label}: ${link.href}`),
    '',
    reason,
    signOff,
    '',
  ].join('\n');

  return { subject, html, text };
}

export interface NoticeInput {
  readonly workshop: Workshop;
  readonly payment: PaymentRow;
  /** Absent for a free test booking, which takes no number. */
  readonly bookingNumber: number | undefined;
  readonly placesTaken: number;
}

function ticketOf(workshop: Workshop, amount: number): string {
  if (amount === workshop.earlyBird?.price) return 'Early bird';
  if (amount === workshop.price) return 'Standard';
  return 'Other price';
}

const NOT_GIVEN = 'not given';

export function renderOrganiserNotice(input: NoticeInput): RenderedEmail {
  const { workshop, payment } = input;
  const name = cleanBuyerText(payment.buyerName);
  const instagram = cleanBuyerText(payment.instagram);
  const testBooking = isTestBooking(payment);
  if (!testBooking && input.bookingNumber === undefined) {
    throw new Error('a paid booking needs its number');
  }
  const headline = testBooking
    ? 'Test booking, holds no place'
    : `Booking ${String(input.bookingNumber)} of ${String(workshop.capacity)}`;
  const taken = `${String(input.placesTaken)} places taken now`;
  const paidAt = plainSpaces(
    formatInstant({
      ...workshop.start,
      epoch: payment.eventCreated as EpochSeconds,
    }),
  );
  const rows: Detail[] = [
    name === null
      ? plainDetail('Name', NOT_GIVEN)
      : { label: 'Name', plain: name, html: isolated(name) },
    instagram === null
      ? plainDetail('Instagram', NOT_GIVEN)
      : { label: 'Instagram', plain: instagram, html: isolated(instagram) },
    plainDetail('Ticket', ticketOf(workshop, payment.amount)),
    plainDetail(
      'Paid',
      formatPrice(payment.amount, payment.currency.toUpperCase()),
    ),
    plainDetail('Paid at', paidAt),
  ];

  const subject = `${headline}: ${workshop.title}`;
  const preheader = `${taken}. ${workshop.title}.`;
  const reason = `You are receiving this because you organise ${workshop.title}.`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(subject)}</title>
<style>${layoutStyle()}
</style>
</head>
<body style="margin:0;padding:0;background-color:${LILAC};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader)}${'&nbsp;&zwnj;'.repeat(40)}</div>
<table role="presentation" class="outer" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${LILAC};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:${WHITE};border-radius:20px;">
<tr><td class="band pad" style="background-color:${NIGHT};padding:32px 32px 28px;border-radius:20px 20px 0 0;">
<div style="font:800 12px/1.4 ${SANS};letter-spacing:.14em;text-transform:uppercase;color:${LILAC};">New booking</div>
<h1 style="margin:10px 0 0;font:700 32px/1.1 ${SERIF};color:${WHITE};">${escapeHtml(headline)}</h1>
</td></tr>
<tr><td class="pad" style="padding:28px 32px 8px;">
<p class="ink" style="margin:0 0 20px;font:17px/1.55 ${SANS};color:${INK};">${escapeHtml(taken)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${rows.map(detailRow).join('\n')}
</table>
</td></tr>
<tr><td class="pad" style="padding:24px 32px 32px;">
<p class="muted" style="margin:0;font:13px/1.5 ${SANS};color:${NIGHT};">${escapeHtml(reason)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;

  const text = [
    workshop.title,
    headline,
    taken,
    '',
    ...rows.map((row) => `${row.label}: ${row.plain}`),
    '',
    reason,
    '',
  ].join('\n');

  return { subject, html, text };
}
