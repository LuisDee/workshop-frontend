import { offlinePayments } from './offline';
import { createRealPayments, type RealDeps } from './real';
import type { Payments } from './types';

export type { Payments, PortMode } from './types';
export type { RealDeps } from './real';

export function createPayments(
  offline: boolean,
  realDeps: () => Promise<RealDeps> = () =>
    Promise.reject(new Error('payments: real mode has no source of keys')),
): Payments {
  return offline ? offlinePayments : createRealPayments(realDeps);
}
