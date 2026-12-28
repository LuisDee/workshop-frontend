import type { Workshop } from './content-schema';
import { formatPrice, priceAt, type PriceQuote } from './price';
import { formatInstant } from './when';

export const standardNote = (amount: string) => `${amount} a ticket`;
export const earlyNote = (amount: string, until: string, capped: boolean) =>
  `${amount} early bird, until ${until}${capped ? ' or sold out' : ''}`;

export const fallbackLead = 'If early bird is closed,';
export const fallbackLabel = (price: string) =>
  `buy a standard ticket for ${price}`;

export function earlySentence(
  workshop: Workshop,
  now: Date,
  tier?: PriceQuote['tier'],
): string | undefined {
  const quote = priceAt(workshop, now);
  if (quote.tier !== 'early') return undefined;
  const capped = workshop.earlyBird?.places !== undefined;
  if (tier === 'standard')
    return capped ? 'Early bird has sold out.' : undefined;
  const money = (amount: number) =>
    `${formatPrice(amount, workshop.currency)} ${workshop.currency}`;
  const orSoldOut = capped ? ' or until it sells out' : '';
  return `Early-bird price ${money(quote.amount)} until ${formatInstant(quote.deadline)}${orSoldOut}, then ${money(workshop.price)}.`;
}
