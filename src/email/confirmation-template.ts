import { escapeHtml } from './text';
import type { DateParts, TimeParts } from './when-parts';

export interface ContactLink {
  readonly name: string;
  readonly href: string;
}

export interface ConfirmationFields {
  readonly subject: string;
  readonly title: string;
  readonly hosts: readonly string[];
  readonly firstName: string | null;
  readonly preheader: string;
  readonly date: DateParts;
  readonly time: TimeParts;
  readonly venue: string;
  readonly address: string;
  readonly mapUrl: string | null;
  readonly paid: string;
  readonly testNote: string | null;
  readonly contacts: readonly ContactLink[];
}

const BRING = [
  'Your favorite pair of heels',
  'Knee pads (if you have them)',
  'Water bottle',
  'Comfortable dancewear you feel confident in',
  'An open mind and good energy',
] as const;

const ARRIVE =
  'Please arrive 10\u201315 minutes early to find parking, get settled and ready to dance. Double-check the address before heading out so you arrive at the correct location.';

const WELCOME_TAIL =
  "Whether this is your first time dancing in heels or you're simply looking to try something new, this is your space to learn, move, and build confidence.";

const NO_REPLY =
  'Replies to this email are not read. For questions, message Steph or Deja on Instagram.';

export const signOff = (hosts: readonly string[]): string => hosts.join(' & ');

const greetingText = (first: string | null): string =>
  first === null ? 'Hi there!' : `Hi ${first}!`;

const LABEL =
  'padding:16px 0;border-bottom:1px solid #43377f;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#b8a9e8;font-weight:600;';
const VALUE = 'padding:14px 0;border-bottom:1px solid #43377f;color:#ffffff;';
const SECTION =
  'font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#b8a9e8;font-weight:600;padding:36px 0 12px 0;';

function row(label: string, valueHtml: string, last: boolean): string {
  const labelStyle = last
    ? LABEL.replace('border-bottom:1px solid #43377f;', '')
    : LABEL;
  const valueStyle = last
    ? VALUE.replace('border-bottom:1px solid #43377f;', '')
    : VALUE;
  return `            <tr>
              <td class="label-col" width="130" valign="top" style="${labelStyle}">${label}</td>
              <td class="value-col" valign="top" style="${valueStyle}">${valueHtml}</td>
            </tr>`;
}

function mapRow(url: string): string {
  return `            <tr>
              <td class="label-col" width="130" valign="top" style="padding:16px 0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#b8a9e8;font-weight:600;">Map</td>
              <td class="value-col" valign="top" style="padding:12px 0;">
                <a href="${escapeHtml(url)}" style="display:inline-block;background:#e8dcff;color:#251d49;text-decoration:none;font-weight:600;font-size:14px;padding:10px 20px;border-radius:999px;">Open in Apple Maps</a>
              </td>
            </tr>`;
}

function titleHtml(title: string): string {
  const cut = title.lastIndexOf(' ');
  if (cut < 0) return escapeHtml(title);
  return `${escapeHtml(title.slice(0, cut))} <em style="font-style:italic;color:#e8dcff;">${escapeHtml(title.slice(cut + 1))}</em>`;
}

export function confirmationHtml(f: ConfirmationFields): string {
  const first =
    f.firstName === null
      ? 'Hi there!'
      : `Hi <span dir="auto" style="unicode-bidi:isolate">${escapeHtml(f.firstName)}</span>!`;
  const hosts = escapeHtml(signOff(f.hosts));
  const dateHtml = `${escapeHtml(f.date.weekday)}, ${escapeHtml(f.date.month)} ${String(f.date.day)}<sup style="font-size:10px;line-height:0;">${f.date.suffix}</sup>, ${escapeHtml(f.date.year)}`;
  const lastIsMap = f.mapUrl !== null;
  const detailRows = [
    row('Workshop', escapeHtml(f.title), false),
    row('Date', dateHtml, false),
    row('Time', escapeHtml(`${f.time.range} ${f.time.zone}`), false),
    row('Location', escapeHtml(f.venue), false),
    row('Address', escapeHtml(f.address), false),
    row('Paid', escapeHtml(f.paid), !lastIsMap && f.testNote === null),
    ...(f.testNote === null
      ? []
      : [row('Booking', escapeHtml(f.testNote), !lastIsMap)]),
    ...(f.mapUrl === null ? [] : [mapRow(f.mapUrl)]),
  ].join('\n');
  const contacts = f.contacts
    .map((c) => `<a href="${escapeHtml(c.href)}">${escapeHtml(c.name)}</a>`)
    .join(' &amp; ');
  const noReply = `Replies to this email are not read. For questions, message ${contacts} on Instagram.`;
  const bring = BRING.map(
    (item) =>
      `        <tr><td valign="top" style="padding:3px 12px 3px 0;color:#b8a9e8;">\u2726</td><td style="padding:3px 0;">${escapeHtml(item)}</td></tr>`,
  ).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(f.subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  body { margin:0; padding:0; background:#1a1530; }
  a { color:#d9cdfb; }
  @media (max-width:620px) {
    .container { width:100% !important; }
    .pad { padding-left:24px !important; padding-right:24px !important; }
    .h1 { font-size:36px !important; line-height:40px !important; }
    .label-col { display:block !important; width:100% !important; padding-bottom:2px !important; }
    .value-col { display:block !important; width:100% !important; padding-top:0 !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:#1a1530;">

<!-- Preheader (hidden preview text) -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#1a1530;">
  ${escapeHtml(f.preheader)}
</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1a1530" style="background:#1a1530;background-image:linear-gradient(160deg,#2a2150 0%,#1a1530 55%,#241a3d 100%);">
<tr><td align="center" style="padding:32px 12px;">

  <table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;">

    <!-- Header -->
    <tr><td align="center" style="padding:8px 0 24px 0;font-family:'Inter Tight',Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#b8a9e8;">
      ${hosts} &nbsp;·&nbsp; Presents
    </td></tr>

    <!-- Hero card -->
    <tr><td bgcolor="#2e2559" class="pad" style="background:#2e2559;background-image:linear-gradient(135deg,#4a3d8f 0%,#2e2559 60%,#3a2c6b 100%);border:1px solid #5b4da3;border-radius:24px 24px 0 0;padding:48px 40px 40px 40px;">
      <div style="font-family:'Inter Tight',Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#d9cdfb;font-weight:600;padding-bottom:14px;">Booking confirmed</div>
      <div class="h1" style="font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-size:46px;line-height:50px;color:#ffffff;font-weight:400;">
        ${titleHtml(f.title)}
      </div>
    </td></tr>

    <!-- Body card -->
    <tr><td bgcolor="#251d49" class="pad" style="background:#251d49;border:1px solid #5b4da3;border-top:0;border-radius:0 0 24px 24px;padding:36px 40px 40px 40px;font-family:'Inter Tight',Helvetica,Arial,sans-serif;color:#ece6ff;">

      <p style="margin:0 0 16px 0;font-family:'Instrument Serif',Georgia,serif;font-size:28px;line-height:32px;color:#ffffff;">${first}</p>

      <p style="margin:0 0 32px 0;font-size:16px;line-height:26px;color:#d9d0f5;">
        We're so excited to have you joining us for our ${escapeHtml(f.title)}! ${escapeHtml(WELCOME_TAIL)}
      </p>

      <!-- Details -->
      <div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#b8a9e8;font-weight:600;padding-bottom:12px;">The details</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#2e2559;border:1px solid #4a3d8f;border-radius:16px;">
        <tr><td style="padding:8px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:15px;line-height:22px;">

${detailRows}

          </table>
        </td></tr>
      </table>

      <!-- What to bring -->
      <div style="${SECTION}">What to bring</div>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="font-size:16px;line-height:26px;color:#ece6ff;">
${bring}
      </table>

      <!-- Before you arrive -->
      <div style="${SECTION}">Before you arrive</div>
      <p style="margin:0;font-size:16px;line-height:26px;color:#d9d0f5;">
        ${escapeHtml(ARRIVE)}
      </p>

      <!-- Sign off -->
      <div style="padding-top:40px;">
        <div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#b8a9e8;font-weight:600;padding-bottom:6px;">With love,</div>
        <div style="font-family:'Instrument Serif',Georgia,serif;font-style:italic;font-size:32px;line-height:36px;color:#ffffff;">${hosts}</div>
      </div>

    </td></tr>

    <!-- Footer -->
    <tr><td align="center" style="padding:24px 20px 8px 20px;font-family:'Inter Tight',Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:#8f82c4;">
      You're receiving this because you booked a place at the ${escapeHtml(f.title)}.<br>
      ${noReply}
    </td></tr>

  </table>

</td></tr>
</table>
</body>
</html>
`;
}

export function confirmationText(f: ConfirmationFields): string {
  const lines = [
    `${signOff(f.hosts)} presents`,
    'Booking confirmed',
    f.title,
    '',
    greetingText(f.firstName),
    '',
    `We're so excited to have you joining us for our ${f.title}! ${WELCOME_TAIL}`,
    '',
    'THE DETAILS',
    `Workshop: ${f.title}`,
    `Date: ${f.date.weekday}, ${f.date.month} ${String(f.date.day)}${f.date.suffix}, ${f.date.year}`,
    `Time: ${f.time.range} ${f.time.zone}`,
    `Location: ${f.venue}`,
    `Address: ${f.address}`,
    `Paid: ${f.paid}`,
    ...(f.testNote === null ? [] : [`Booking: ${f.testNote}`]),
    ...(f.mapUrl === null ? [] : [`Map: ${f.mapUrl}`]),
    '',
    'WHAT TO BRING',
    ...BRING.map((item) => `- ${item}`),
    '',
    'BEFORE YOU ARRIVE',
    ARRIVE,
    '',
    'With love,',
    signOff(f.hosts),
    '',
    '--',
    `You're receiving this because you booked a place at the ${f.title}.`,
    NO_REPLY,
    ...f.contacts.map((c) => `${c.name}: ${c.href}`),
    '',
  ];
  return lines.join('\n');
}
