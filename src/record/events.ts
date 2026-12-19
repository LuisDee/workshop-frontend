/** The one list of Stripe events we record. The webhook handler and the endpoint the sync creates both read it. */
export const HANDLED_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'refund.created',
  'refund.updated',
  'refund.failed',
  'charge.refunded',
  'charge.dispute.created',
  'charge.dispute.updated',
  'charge.dispute.closed',
  'charge.dispute.funds_withdrawn',
  'charge.dispute.funds_reinstated',
] as const;

export type HandledEvent = (typeof HANDLED_EVENTS)[number];

export function isHandled(type: string): type is HandledEvent {
  return (HANDLED_EVENTS as readonly string[]).includes(type);
}

/** Orders events of one object that share a timestamp: the order Stripe emits them in. */
export const EVENT_RANK: Readonly<Record<HandledEvent, number>> = {
  'checkout.session.completed': 0,
  'checkout.session.async_payment_succeeded': 1,
  'checkout.session.async_payment_failed': 2,
  'refund.created': 0,
  'refund.updated': 1,
  'refund.failed': 2,
  'charge.refunded': 3,
  'charge.dispute.created': 0,
  'charge.dispute.updated': 1,
  'charge.dispute.funds_withdrawn': 2,
  'charge.dispute.funds_reinstated': 3,
  'charge.dispute.closed': 4,
};
