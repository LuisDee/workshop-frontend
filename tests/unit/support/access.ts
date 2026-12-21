import {
  SignJWT,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type CryptoKey,
  type JWK,
} from 'jose';
import type { DoorWorkshop } from '../../../src/admin/door-list';
import {
  decide,
  type DoorDecision,
} from '../../../src/admin/door-list-handler';
import type { Row } from '../../../src/record/row';
import { rowOf, sessionEvent } from './record';

export const TEAM = 'https://team.example.cloudflareaccess.com';
export const AUDIENCE = 'aud-tag-for-tests-0123456789abcdef';
export const ALLOWED = 'door.one@example.com';
export const ALLOWED_TWO = 'Door.Two@Example.com';

export const ENV = {
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUDIENCE: AUDIENCE,
  ACCESS_ALLOWED_EMAILS: `${ALLOWED}, ${ALLOWED_TWO}`,
};

export const WORKSHOP: DoorWorkshop = {
  label: 'wk-test',
  capacity: 55,
  price: 6500,
  earlyBirdPrice: 5000,
  currency: 'USD',
  zone: 'America/Los_Angeles',
};

export interface KeyPair {
  readonly privateKey: CryptoKey;
  readonly publicKey: CryptoKey;
  readonly jwk: JWK;
}

export async function keyPair(kid: string): Promise<KeyPair> {
  const pair = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'RS256' };
  return { privateKey: pair.privateKey, publicKey: pair.publicKey, jwk };
}

export const keysOf = (...pairs: KeyPair[]) =>
  createLocalJWKSet({ keys: pairs.map((pair) => pair.jwk) });

export interface TokenOptions {
  readonly email?: string | undefined;
  readonly audience?: string | string[];
  readonly issuer?: string;
  readonly expiresIn?: string | number;
  readonly kid?: string;
}

export async function signed(
  pair: KeyPair,
  options: TokenOptions = {},
): Promise<string> {
  return new SignJWT({
    ...(options.email === undefined ? {} : { email: options.email }),
  })
    .setProtectedHeader({
      alg: 'RS256',
      kid: options.kid ?? pair.jwk.kid ?? '',
    })
    .setIssuer(options.issuer ?? TEAM)
    .setAudience(options.audience ?? AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '5m')
    .sign(pair.privateKey);
}

const b64 = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

export function unsecured(email: string): string {
  const payload = {
    email,
    iss: TEAM,
    aud: AUDIENCE,
    exp: Math.floor(Date.now() / 1000) + 300,
  };
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64(payload)}.`;
}

export async function hs256WithPublicKey(
  pair: KeyPair,
  email: string,
): Promise<string> {
  const secret = new TextEncoder().encode(JSON.stringify(pair.jwk));
  return new SignJWT({ email })
    .setProtectedHeader({ alg: 'HS256', kid: pair.jwk.kid ?? '' })
    .setIssuer(TEAM)
    .setAudience(AUDIENCE)
    .setExpirationTime('5m')
    .sign(secret);
}

export const rowsFor = (...events: unknown[]): Row[] =>
  events.map((event) => rowOf(event as Parameters<typeof rowOf>[0]));

export const BUYER_EMAILS = [
  'ana.buyer@example.com',
  'bo.buyer@example.com',
] as const;

export const paidRows = (): Row[] =>
  rowsFor(
    sessionEvent({
      sessionId: 'cs_a',
      name: 'Ana Dancer',
      email: BUYER_EMAILS[0],
      instagram: '@ana.dances',
      amount: 5000,
    }),
    sessionEvent({
      sessionId: 'cs_b',
      name: 'Bo Mover',
      email: BUYER_EMAILS[1],
      instagram: null,
      amount: 6500,
    }),
  );

export interface Run {
  readonly decision: DoorDecision;
  readonly reads: { count: number };
  readonly logs: Record<string, unknown>[];
  readonly workshopReads: { count: number };
}

export async function runDoor(options: {
  readonly headers?: Record<string, string>;
  readonly method?: string;
  readonly env?: Record<string, string | undefined>;
  readonly keys: ReturnType<typeof keysOf> | (() => never);
  readonly rows?: Row[];
  readonly readFails?: boolean;
  readonly workshop?: () => DoorWorkshop;
}): Promise<Run> {
  const reads = { count: 0 };
  const workshopReads = { count: 0 };
  const logs: Record<string, unknown>[] = [];
  const decision = await decide({
    request: new Request('https://example.com/admin/door-list', {
      method: options.method ?? 'GET',
      headers: options.headers ?? {},
    }),
    env: options.env ?? ENV,
    keysFor: () => options.keys,
    readRows: () => {
      reads.count += 1;
      return options.readFails
        ? Promise.reject(new Error('database is down'))
        : Promise.resolve(options.rows ?? paidRows());
    },
    workshop: () => {
      workshopReads.count += 1;
      return (options.workshop ?? (() => WORKSHOP))();
    },
    log: (line) => logs.push(line),
  });
  return { decision, reads, logs, workshopReads };
}
