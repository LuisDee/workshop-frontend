import type { LedgerEntry } from './row';

export type AppendResult = 'inserted' | 'duplicate';

export interface Ledger {
  append(row: LedgerEntry): Promise<AppendResult>;
  all(): Promise<LedgerEntry[]>;
}
