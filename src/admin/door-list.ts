import { LOCALE } from '../lib/locale';
import { formatPrice } from '../lib/price';
import { compareRows, ledgerView } from '../record/derive';
import type { LedgerEntry, PaymentRow } from '../record/row';

export interface DoorWorkshop {
  readonly label: string;
  readonly capacity: number;
  readonly price: number;
  readonly earlyBirdPrice: number | null;
  readonly currency: string;
  readonly zone: string;
}

export type DoorState = 'paid' | 'part refunded' | 'refunded' | 'disputed';
export type Ticket = 'Early bird' | 'Standard' | 'Other';

export interface DoorBooking {
  readonly name: string;
  readonly email: string | null;
  readonly instagram: string | null;
  readonly ticket: Ticket;
  readonly amountPaid: string;
  readonly paidAt: string;
  readonly state: DoorState;
}

export interface DoorList {
  readonly taken: number;
  readonly capacity: number;
  readonly bookings: readonly DoorBooking[];
}

export const NO_NAME = 'Name not given';

function ticketFor(paid: number, currency: string, w: DoorWorkshop): Ticket {
  if (currency.toUpperCase() !== w.currency.toUpperCase()) return 'Other';
  if (w.earlyBirdPrice !== null && paid === w.earlyBirdPrice) {
    return 'Early bird';
  }
  return paid === w.price ? 'Standard' : 'Other';
}

export function buildDoorList(
  rows: readonly LedgerEntry[],
  workshop: DoorWorkshop,
): DoorList {
  const view = ledgerView(rows, { linkIds: [], workshop: workshop.label });
  const when = new Intl.DateTimeFormat(LOCALE, {
    timeZone: workshop.zone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  const paidAt = (sessionId: string): string => {
    const [payment] = rows
      .filter(
        (row): row is PaymentRow =>
          row.kind === 'payment' && row.sessionId === sessionId,
      )
      .sort(compareRows);
    return payment ? when.format(payment.eventCreated * 1000) : '';
  };
  const bookings = view.attendees.flatMap((a): DoorBooking[] =>
    a.state === 'failed'
      ? []
      : [
          {
            name: a.name ?? NO_NAME,
            email: a.email,
            instagram: a.instagram,
            ticket: ticketFor(a.paidAmount, a.currency, workshop),
            amountPaid: formatPrice(a.paidAmount, a.currency),
            paidAt: paidAt(a.sessionId),
            state: a.state === 'part_refunded' ? 'part refunded' : a.state,
          },
        ],
  );
  return {
    taken: view.attendees.filter(
      (a) => a.state !== 'failed' && a.state !== 'refunded',
    ).length,
    capacity: workshop.capacity,
    bookings,
  };
}
