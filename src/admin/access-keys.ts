import { createRemoteJWKSet } from 'jose';
import type { AccessConfig } from './access-config';
import type { AccessKeys } from './access-verify';

const sets = new Map<string, AccessKeys>();

export function remoteKeys(config: AccessConfig): AccessKeys {
  const known = sets.get(config.teamDomain);
  if (known) return known;
  const made = createRemoteJWKSet(
    new URL(`${config.teamDomain}/cdn-cgi/access/certs`),
  );
  sets.set(config.teamDomain, made);
  return made;
}
