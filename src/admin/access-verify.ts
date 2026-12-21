import { errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { AccessConfig } from './access-config';

export type ReasonCode =
  | 'method'
  | 'not-configured'
  | 'no-header'
  | 'malformed'
  | 'bad-algorithm'
  | 'bad-signature'
  | 'unknown-key'
  | 'keys-unreachable'
  | 'expired'
  | 'wrong-audience'
  | 'wrong-issuer'
  | 'claim-invalid'
  | 'no-email'
  | 'email-not-allowed';

export type AccessResult =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly reason: ReasonCode };

export type AccessKeys = JWTVerifyGetKey;

class KeysUnreachable extends Error {}

function reachable(keys: AccessKeys): AccessKeys {
  return async (header, token) => {
    try {
      return await keys(header, token);
    } catch (error) {
      if (
        error instanceof errors.JWKSNoMatchingKey ||
        error instanceof errors.JWKSMultipleMatchingKeys
      ) {
        throw error;
      }
      throw new KeysUnreachable();
    }
  };
}

function reasonFor(error: unknown): ReasonCode {
  if (error instanceof KeysUnreachable) return 'keys-unreachable';
  if (error instanceof errors.JWTExpired) return 'expired';
  if (error instanceof errors.JWTClaimValidationFailed) {
    if (error.claim === 'aud') return 'wrong-audience';
    if (error.claim === 'iss') return 'wrong-issuer';
    return 'claim-invalid';
  }
  if (error instanceof errors.JOSEAlgNotAllowed) return 'bad-algorithm';
  if (error instanceof errors.JWSSignatureVerificationFailed) {
    return 'bad-signature';
  }
  if (
    error instanceof errors.JWKSNoMatchingKey ||
    error instanceof errors.JWKSMultipleMatchingKeys
  ) {
    return 'unknown-key';
  }
  return 'malformed';
}

export async function verifyAccess(input: {
  readonly token: string | null;
  readonly config: AccessConfig;
  readonly keys: AccessKeys;
}): Promise<AccessResult> {
  const { token, config } = input;
  if (token === null || token === '') return { ok: false, reason: 'no-header' };
  let email: unknown;
  try {
    const { payload } = await jwtVerify(token, reachable(input.keys), {
      algorithms: ['RS256'],
      issuer: config.teamDomain,
      audience: config.audience,
      requiredClaims: ['exp'],
    });
    email = payload.email;
  } catch (error) {
    return { ok: false, reason: reasonFor(error) };
  }
  if (typeof email !== 'string') return { ok: false, reason: 'no-email' };
  if (!config.allowedEmails.includes(email.toLowerCase())) {
    return { ok: false, reason: 'email-not-allowed' };
  }
  return { ok: true, email: email.toLowerCase() };
}
