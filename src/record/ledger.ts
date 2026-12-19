import type { Row } from './row';

export type AppendResult = 'inserted' | 'duplicate';

/** Insert-only. There is no way to change or remove a row through this port. */
export interface Ledger {
  append(row: Row): Promise<AppendResult>;
  all(): Promise<Row[]>;
}
