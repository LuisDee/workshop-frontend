import {
  parseAccessConfig,
  type AccessConfig,
  type RawAccessEnv,
} from './access-config';
import {
  verifyAccess,
  type AccessKeys,
  type ReasonCode,
} from './access-verify';
import { buildDoorList, type DoorList, type DoorWorkshop } from './door-list';
import type { LedgerEntry } from '../record/row';

export type DoorDecision =
  | { readonly kind: 'refuse'; readonly reason: ReasonCode }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'list'; readonly view: DoorList };

export interface DoorDeps {
  readonly request: Request;
  readonly env: RawAccessEnv;
  readonly keysFor: (config: AccessConfig) => AccessKeys;
  readonly readRows: () => Promise<readonly LedgerEntry[]>;
  readonly workshop: () => DoorWorkshop;
  readonly log: (line: Record<string, unknown>) => void;
}

export const ACCESS_HEADER = 'Cf-Access-Jwt-Assertion';

export const DOOR_LIST_PATH = '/admin/door-list';

export type LockDeps = Pick<DoorDeps, 'request' | 'env' | 'keysFor' | 'log'>;

export type LockDecision =
  | { readonly kind: 'refuse'; readonly reason: ReasonCode }
  | { readonly kind: 'ok' };

export async function lock(deps: LockDeps): Promise<LockDecision> {
  const refuse = (reason: ReasonCode): LockDecision => {
    deps.log({ event: 'door-list', outcome: 'refused', reason });
    return { kind: 'refuse', reason };
  };
  if (deps.request.method !== 'GET' && deps.request.method !== 'HEAD') {
    return refuse('method');
  }
  const config = parseAccessConfig(deps.env);
  if (config === null) return refuse('not-configured');
  const access = await verifyAccess({
    token: deps.request.headers.get(ACCESS_HEADER),
    config,
    keys: deps.keysFor(config),
  });
  if (!access.ok) return refuse(access.reason);
  return { kind: 'ok' };
}

export type IndexDecision =
  | { readonly kind: 'refuse'; readonly reason: ReasonCode }
  | {
      readonly kind: 'redirect';
      readonly location: typeof DOOR_LIST_PATH;
      readonly status: 302;
    };

export async function decideIndex(deps: LockDeps): Promise<IndexDecision> {
  const locked = await lock(deps);
  if (locked.kind === 'refuse') return locked;
  return { kind: 'redirect', location: DOOR_LIST_PATH, status: 302 };
}

export async function decide(deps: DoorDeps): Promise<DoorDecision> {
  const locked = await lock(deps);
  if (locked.kind === 'refuse') return locked;
  try {
    const workshop = deps.workshop();
    const rows = await deps.readRows();
    return { kind: 'list', view: buildDoorList(rows, workshop) };
  } catch {
    deps.log({ event: 'door-list', outcome: 'unreadable' });
    return { kind: 'unreadable' };
  }
}
