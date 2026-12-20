import { z } from 'astro/zod';
import type { D1Like } from '../record/d1-ledger';
import {
  EMAIL_EVENTS,
  EMAIL_KIND,
  type EmailLogEvent,
  type EmailStore,
  type Intent,
} from './ports';

const INTENTS_SQL =
  'SELECT session_id, kind, created_at FROM email_outbox ORDER BY id';

const EVENTS_SQL = `SELECT session_id, kind, seq, event, at, provider_id, reason
FROM email_log ORDER BY id`;

const APPEND_SQL = `INSERT INTO email_log
  (session_id, kind, seq, event, at, provider_id, reason)
SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
WHERE NOT EXISTS (
  SELECT 1 FROM email_log WHERE session_id = ?1 AND kind = ?2 AND seq = ?3
)`;

const intentRow = z.object({
  session_id: z.string(),
  kind: z.literal(EMAIL_KIND),
  created_at: z.number(),
});

const eventRow = z.object({
  session_id: z.string(),
  kind: z.literal(EMAIL_KIND),
  seq: z.number().int().positive(),
  event: z.enum(EMAIL_EVENTS),
  at: z.number(),
  provider_id: z.string().nullable(),
  reason: z.string().nullable(),
});

export function createD1EmailStore(db: D1Like): EmailStore {
  return {
    async intents(): Promise<Intent[]> {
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
          kind: row.kind,
          seq: row.seq,
          event: row.event,
          at: row.at,
          providerId: row.provider_id,
          reason: row.reason,
        };
      });
    },
    async append(event: EmailLogEvent): Promise<'inserted' | 'taken'> {
      const result = await db
        .prepare(APPEND_SQL)
        .bind(
          event.sessionId,
          event.kind,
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
