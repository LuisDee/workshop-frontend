export interface RawAccessEnv {
  readonly ACCESS_TEAM_DOMAIN?: string | undefined;
  readonly ACCESS_AUDIENCE?: string | undefined;
  readonly ACCESS_ALLOWED_EMAILS?: string | undefined;
}

export interface AccessConfig {
  readonly teamDomain: string;
  readonly audience: string;
  readonly allowedEmails: readonly string[];
}

function originOf(value: string): string | null {
  try {
    const url = new URL(value.trim());
    const plain =
      url.protocol === 'https:' &&
      url.pathname === '/' &&
      url.search === '' &&
      url.hash === '' &&
      url.username === '' &&
      url.password === '';
    return plain ? url.origin : null;
  } catch {
    return null;
  }
}

export function parseAccessConfig(raw: RawAccessEnv): AccessConfig | null {
  const teamDomain = originOf(raw.ACCESS_TEAM_DOMAIN ?? '');
  const audience = (raw.ACCESS_AUDIENCE ?? '').trim();
  const allowedEmails = (raw.ACCESS_ALLOWED_EMAILS ?? '')
    .split(',')
    .map((address) => address.trim().toLowerCase());
  if (teamDomain === null || audience === '') return null;
  if (allowedEmails.some((address) => !/^[^\s@]+@[^\s@]+$/.test(address))) {
    return null;
  }
  return { teamDomain, audience, allowedEmails };
}
