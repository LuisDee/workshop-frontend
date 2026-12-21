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
import type { Row } from '../record/row';

export type DoorDecision =
  | { readonly kind: 'refuse'; readonly reason: ReasonCode }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'list'; readonly view: DoorList };

export interface DoorDeps {
  readonly request: Request;
  readonly env: RawAccessEnv;
  readonly keysFor: (config: AccessConfig) => AccessKeys;
  readonly readRows: () => Promise<readonly Row[]>;
  readonly workshop: () => DoorWorkshop;
  readonly log: (line: Record<string, unknown>) => void;
}

export const ACCESS_HEADER = 'Cf-Access-Jwt-Assertion';

export async function decide(deps: DoorDeps): Promise<DoorDecision> {
  const refuse = (reason: ReasonCode): DoorDecision => {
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
  try {
    const workshop = deps.workshop();
    const rows = await deps.readRows();
    return { kind: 'list', view: buildDoorList(rows, workshop) };
  } catch {
    deps.log({ event: 'door-list', outcome: 'unreadable' });
    return { kind: 'unreadable' };
  }
}
