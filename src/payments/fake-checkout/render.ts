import { formatPrice } from '../../lib/price';
import type { Screen } from './types';

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ] ?? c,
  );

function page(
  screen: string,
  heading: string,
  body: string,
  back: string,
): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(heading)}</title>
</head>
<body>
<main data-screen="${screen}">
<h1>${escapeHtml(heading)}</h1>
${body}
<p><a href="${escapeHtml(back)}" data-testid="back">Back</a></p>
</main>
</body>
</html>
`;
}

function form(
  sessionId: string,
  amount: string,
  tier: string,
  back: string,
): string {
  return `<p>Amount to pay now: <strong data-testid="amount">${escapeHtml(amount)}</strong> <span data-testid="tier">(${tier} price)</span></p>
<form method="post">
<input type="hidden" name="session" value="${escapeHtml(sessionId)}">
<input type="hidden" name="back" value="${escapeHtml(back)}">
<button type="submit">Pay ${escapeHtml(amount)}</button>
</form>`;
}

/** The HTML of every screen except a redirect, which has no body. */
export function renderScreen(
  screen: Exclude<Screen, { kind: 'redirect' }>,
  back: string,
): string {
  switch (screen.kind) {
    case 'pay':
    case 'declined': {
      const amount = formatPrice(screen.amount, screen.currency);
      const notice =
        screen.kind === 'declined'
          ? '<p role="alert">Your card was declined. Try again with another card.</p>\n'
          : '';
      return page(
        screen.kind === 'pay' ? 'pay' : 'declined',
        screen.title,
        notice + form(screen.sessionId, amount, screen.tier, back),
        back,
      );
    }
    case 'soldOut':
      return page(
        'sold-out',
        'Sold out',
        `<p>${escapeHtml(screen.message)}</p>`,
        back,
      );
    case 'expired':
      return page(
        'expired',
        'Session expired',
        '<p>This checkout session has expired. Go back and start again.</p>',
        back,
      );
  }
}
