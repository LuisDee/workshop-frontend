import { offlinePayments } from './offline';
import { realPayments } from './real';
import type { Payments } from './types';

export type { Payments, PortMode } from './types';

const byMode = { offline: offlinePayments, real: realPayments } as const;

export function createPayments(offline: boolean): Payments {
  return byMode[offline ? 'offline' : 'real'];
}
