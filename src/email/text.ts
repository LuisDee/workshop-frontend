const MAX_BUYER_TEXT = 80;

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

export const plainSpaces = (text: string): string =>
  text.replace(/[\u202f\u2009]/g, ' ');

export function firstName(name: string | null): string | null {
  const clean = cleanBuyerText(name);
  return clean === null ? null : (clean.split(' ')[0] ?? null);
}
