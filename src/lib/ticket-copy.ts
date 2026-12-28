import type { Workshop } from './content-schema';
import { formatPrice, priceAt, type PriceQuote } from './price';
import { formatInstant } from './when';

export const standardNote = (amount: string) => `${amount} a ticket`;
export const earlyNote = (amount: string, until: string, capped: boolean) =>
  `${amount} early bird, ${capped ? 'limited places, ' : ''}until ${until}`;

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
  const lead = capped ? 'Early-bird places are limited.' : 'Early-bird price';
  return `${lead} ${money(quote.amount)} until ${formatInstant(quote.deadline)}, then ${money(workshop.price)}.`;
}
