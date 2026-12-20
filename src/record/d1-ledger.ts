import { z } from 'astro/zod';
import { isHandled } from './events';
import type { AppendResult, Ledger } from './ledger';
import { ROW_KINDS, type Row } from './row';

const COLUMNS = [
  'event_id',
  'object_id',
  'object_key',
  'event_type',
  'kind',
  'session_id',
  'payment_intent',
  'charge_id',
  'customer_id',
  'payment_link_id',
  'amount',
  'currency',
  'status',
  'buyer_name',
  'buyer_email',
  'instagram',
  'event_created',
  'stored_at',
  'mode',
  'workshop',
] as const;

const placeholders = COLUMNS.map((_, i) => `?${String(i + 1)}`).join(', ');

const INSERT_SQL = `INSERT INTO payment_events (${COLUMNS.join(', ')})
SELECT ${placeholders}
WHERE NOT EXISTS (
  SELECT 1 FROM payment_events
  WHERE event_id = ?1 OR (object_key = ?3 AND event_type = ?4)
)`;

export const SELECT_SQL = `SELECT ${COLUMNS.join(', ')} FROM payment_events ORDER BY id`;

export interface D1Like {
  prepare(sql: string): {
    bind(...values: (string | number | null)[]): {
      run(): Promise<{ meta: { changes: number } }>;
    };
    all(): Promise<{ results: unknown[] }>;
  };
}

const nullable = z.string().nullable();

const stored = z.object({
  event_id: z.string(),
  object_id: z.string(),
  object_key: z.string(),
  event_type: z.string().refine(isHandled),
  kind: z.enum(ROW_KINDS),
  session_id: nullable,
  payment_intent: nullable,
  charge_id: nullable,
  customer_id: nullable,
  payment_link_id: nullable,
  amount: z.number(),
  currency: z.string(),
  status: z.string(),
  buyer_name: nullable,
  buyer_email: nullable,
  instagram: nullable,
  event_created: z.number(),
  stored_at: z.number(),
  mode: nullable,
  workshop: nullable,
});

function bindings(row: Row): (string | number | null)[] {
  const session = 'sessionId' in row;
  return [
    row.eventId,
    row.objectId,
    row.objectKey,
    row.eventType,
    row.kind,
    session ? row.sessionId : null,
    row.paymentIntent,
    row.chargeId,
    row.customerId,
    session ? row.paymentLinkId : null,
    row.amount,
    row.currency,
    row.status,
    session ? row.buyerName : null,
    session ? row.buyerEmail : null,
    session ? row.instagram : null,
    row.eventCreated,
    row.storedAt,
    session ? row.mode : null,
    session ? row.workshop : null,
  ];
}

function toRow(record: z.output<typeof stored>): Row {
  const common = {
    eventId: record.event_id,
    objectId: record.object_id,
    objectKey: record.object_key,
    eventType: record.event_type,
    paymentIntent: record.payment_intent,
    chargeId: record.charge_id,
    customerId: record.customer_id,
    amount: record.amount,
    currency: record.currency,
    status: record.status,
    eventCreated: record.event_created,
    storedAt: record.stored_at,
  };
  if (record.kind === 'payment' || record.kind === 'payment_failed') {
    return {
      ...common,
      kind: record.kind,
      sessionId: record.session_id ?? record.object_id,
      paymentLinkId: record.payment_link_id,
      mode: record.mode,
      workshop: record.workshop,
      buyerName: record.buyer_name,
      buyerEmail: record.buyer_email,
      instagram: record.instagram,
    };
  }
  return { ...common, kind: record.kind };
}

export function parseStoredRows(records: readonly unknown[]): Row[] {
  return records.map((record) => toRow(stored.parse(record)));
}

export async function selectLedgerRows(db: D1Like): Promise<Row[]> {
  const { results } = await db.prepare(SELECT_SQL).all();
  return parseStoredRows(results);
}

export function createD1Ledger(db: D1Like): Ledger {
  return {
    async append(row: Row): Promise<AppendResult> {
      const result = await db
        .prepare(INSERT_SQL)
        .bind(...bindings(row))
        .run();
      // The insert fires a trigger that writes the email intent, and D1 counts
      // that row too, so a stored payment reports more than one change.
      return result.meta.changes > 0 ? 'inserted' : 'duplicate';
    },
    all: () => selectLedgerRows(db),
  };
}
