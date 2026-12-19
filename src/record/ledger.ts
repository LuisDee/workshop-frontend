import type { Row } from './row';

export type AppendResult = 'inserted' | 'duplicate';

export interface Ledger {
  append(row: Row): Promise<AppendResult>;
  all(): Promise<Row[]>;
}
