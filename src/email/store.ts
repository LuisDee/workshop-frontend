import { z } from 'astro/zod';
import type { D1Like } from '../record/d1-ledger';
import {
  EMAIL_EVENTS,
  TRIGGERED_KINDS,
  type EmailLogEvent,
  type EmailStore,
  type TriggeredIntent,
} from './ports';

const INTENTS_SQL =
  'SELECT session_id, kind, created_at FROM email_outbox ORDER BY id';

const EVENTS_SQL = `SELECT session_id, kind, NULL AS address, seq, event, at, provider_id, reason, 0 AS source, id FROM email_log
UNION ALL
SELECT session_id, 'corrected-confirmation', address, seq, event, at, provider_id, reason, 1, id FROM correction_log
ORDER BY source, id`;

const APPEND_SQL = `INSERT INTO email_log
  (session_id, kind, seq, event, at, provider_id, reason)
SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
WHERE NOT EXISTS (
  SELECT 1 FROM email_log WHERE session_id = ?1 AND kind = ?2 AND seq = ?3
)`;

const APPEND_CORRECTION_SQL = `INSERT INTO correction_log
  (session_id, address, seq, event, at, provider_id, reason)
SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
WHERE NOT EXISTS (
  SELECT 1 FROM correction_log WHERE session_id = ?1 AND address = ?2 AND seq = ?3
)`;

const intentRow = z.object({
  session_id: z.string(),
  kind: z.enum(TRIGGERED_KINDS),
  created_at: z.number(),
});

const logColumns = z.object({
  session_id: z.string(),
  seq: z.number().int().positive(),
  event: z.enum(EMAIL_EVENTS),
  at: z.number(),
  provider_id: z.string().nullable(),
  reason: z.string().nullable(),
});

const eventRow = z.discriminatedUnion('kind', [
  logColumns.extend({ kind: z.enum(TRIGGERED_KINDS) }),
  logColumns.extend({
    kind: z.literal('corrected-confirmation'),
    address: z.string(),
  }),
]);

export function createD1EmailStore(db: D1Like): EmailStore {
  return {
    async intents(): Promise<TriggeredIntent[]> {
      const { results } = await db.prepare(INTENTS_SQL).all();
      return results.map((record) => {
        const row = intentRow.parse(record);
        return {
          sessionId: row.session_id,
          kind: row.kind,
          createdAt: row.created_at,
        };
      });
    },
    async events(): Promise<EmailLogEvent[]> {
      const { results } = await db.prepare(EVENTS_SQL).all();
      return results.map((record) => {
        const row = eventRow.parse(record);
        return {
          sessionId: row.session_id,
          ...(row.kind === 'corrected-confirmation'
            ? { kind: row.kind, address: row.address }
            : { kind: row.kind }),
          seq: row.seq,
          event: row.event,
          at: row.at,
          providerId: row.provider_id,
          reason: row.reason,
        };
      });
    },
    async append(event: EmailLogEvent): Promise<'inserted' | 'taken'> {
      const [sql, which] =
        event.kind === 'corrected-confirmation'
          ? [APPEND_CORRECTION_SQL, event.address]
          : [APPEND_SQL, event.kind];
      const result = await db
        .prepare(sql)
        .bind(
          event.sessionId,
          which,
          event.seq,
          event.event,
          event.at,
          event.providerId,
          event.reason,
        )
        .run();
      return result.meta.changes === 1 ? 'inserted' : 'taken';
    },
  };
}
