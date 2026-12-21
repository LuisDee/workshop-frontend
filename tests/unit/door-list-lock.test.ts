import { beforeAll, describe, expect, it } from 'vitest';
import { ACCESS_HEADER } from '../../src/admin/door-list-handler';
import {
  ALLOWED,
  ALLOWED_TWO,
  BUYER_EMAILS,
  AUDIENCE,
  ENV,
  TEAM,
  WORKSHOP,
  hs256WithPublicKey,
  keyPair,
  keysOf,
  runDoor,
  signed,
  unsecured,
  type KeyPair,
} from './support/access';

let pair: KeyPair;
let other: KeyPair;
let keys: ReturnType<typeof keysOf>;

beforeAll(async () => {
  pair = await keyPair('key-one');
  other = await keyPair('key-one');
  keys = keysOf(pair);
});

const header = (token: string) => ({ [ACCESS_HEADER]: token });

describe('the door list answers 404 and reads nothing unless the lock passes', () => {
  const refusal = async (options: Parameters<typeof runDoor>[0]) => {
    const { decision, reads, workshopReads } = await runDoor(options);
    const answer = JSON.stringify(decision);
    for (const buyer of BUYER_EMAILS) expect(answer).not.toContain(buyer);
    expect(workshopReads.count).toBe(0);
    return { decision, reads: reads.count };
  };
  const refused = (reason: string) => ({
    decision: { kind: 'refuse', reason },
    reads: 0,
  });

  it('refuses a request with no header', async () => {
    expect(await refusal({ keys })).toEqual(refused('no-header'));
  });

  it('refuses a token that is not a token', async () => {
    expect(await refusal({ keys, headers: header('not.a.token') })).toEqual(
      refused('malformed'),
    );
  });

  it('refuses a token for another audience', async () => {
    const token = await signed(pair, {
      email: ALLOWED,
      audience: 'some-other-application',
    });
    expect(await refusal({ keys, headers: header(token) })).toEqual(
      refused('wrong-audience'),
    );
  });

  it('refuses a token from another issuer', async () => {
    const token = await signed(pair, {
      email: ALLOWED,
      issuer: 'https://elsewhere.example.cloudflareaccess.com',
    });
    expect(await refusal({ keys, headers: header(token) })).toEqual(
      refused('wrong-issuer'),
    );
  });

  it('refuses an expired token', async () => {
    const token = await signed(pair, {
      email: ALLOWED,
      expiresIn: Math.floor(Date.now() / 1000) - 600,
    });
    expect(await refusal({ keys, headers: header(token) })).toEqual(
      refused('expired'),
    );
  });

  it('refuses a token with alg none', async () => {
    expect(
      await refusal({
        keys,
        headers: header(unsecured(ALLOWED)),
      }),
    ).toEqual(refused('bad-algorithm'));
  });

  it('refuses an HS256 token signed with the public key as the secret', async () => {
    const token = await hs256WithPublicKey(pair, ALLOWED);
    expect(await refusal({ keys, headers: header(token) })).toEqual(
      refused('bad-algorithm'),
    );
  });

  it('refuses a token signed by another key', async () => {
    const token = await signed(other, { email: ALLOWED });
    expect(await refusal({ keys, headers: header(token) })).toEqual(
      refused('bad-signature'),
    );
  });

  it('refuses a token whose key is not published', async () => {
    const token = await signed(other, { email: ALLOWED, kid: 'not-published' });
    expect(await refusal({ keys, headers: header(token) })).toEqual(
      refused('unknown-key'),
    );
  });

  it('refuses an address that is not on the list', async () => {
    const token = await signed(pair, { email: 'someone.else@example.com' });
    expect(await refusal({ keys, headers: header(token) })).toEqual(
      refused('email-not-allowed'),
    );
  });

  it('refuses a token with no email', async () => {
    const token = await signed(pair, {});
    expect(await refusal({ keys, headers: header(token) })).toEqual(
      refused('no-email'),
    );
  });

  it.each(['ACCESS_TEAM_DOMAIN', 'ACCESS_AUDIENCE', 'ACCESS_ALLOWED_EMAILS'])(
    'refuses a valid token when %s is missing',
    async (name) => {
      const token = await signed(pair, { email: ALLOWED });
      expect(
        await refusal({
          keys,
          headers: header(token),
          env: { ...ENV, [name]: undefined },
        }),
      ).toEqual(refused('not-configured'));
    },
  );

  it.each([
    [
      'a team domain that is not https',
      { ACCESS_TEAM_DOMAIN: 'http://team.example.com' },
    ],
    ['a blank audience', { ACCESS_AUDIENCE: '   ' }],
    ['an empty address list', { ACCESS_ALLOWED_EMAILS: ' , ' }],
  ])('refuses a valid token with %s', async (_name, change) => {
    const token = await signed(pair, { email: ALLOWED });
    expect(
      await refusal({
        keys,
        headers: header(token),
        env: { ...ENV, ...change },
      }),
    ).toEqual(refused('not-configured'));
  });

  it('refuses when the keys cannot be fetched', async () => {
    const token = await signed(pair, { email: ALLOWED });
    expect(
      await refusal({
        keys: () => {
          throw new TypeError('fetch failed');
        },
        headers: header(token),
      }),
    ).toEqual(refused('keys-unreachable'));
  });

  it.each(['POST', 'PUT', 'DELETE', 'PATCH'])(
    'refuses %s even with a valid token',
    async (method) => {
      const token = await signed(pair, { email: ALLOWED });
      expect(await refusal({ keys, headers: header(token), method })).toEqual(
        refused('method'),
      );
    },
  );
});

describe('a valid token for an allowed address gets the list', () => {
  it.each([ALLOWED, ALLOWED_TWO, ALLOWED.toUpperCase()])(
    'lets %s in, whatever the case',
    async (email) => {
      const token = await signed(pair, { email });
      const { decision, reads } = await runDoor({
        keys,
        headers: header(token),
      });
      expect(decision.kind).toBe('list');
      expect(reads.count).toBe(1);
    },
  );

  it('accepts an audience list that contains the tag', async () => {
    const token = await signed(pair, {
      email: ALLOWED,
      audience: ['another-tag', AUDIENCE],
    });
    const { decision } = await runDoor({ keys, headers: header(token) });
    expect(decision.kind).toBe('list');
  });

  it('lets a HEAD request in too', async () => {
    const token = await signed(pair, { email: ALLOWED });
    const { decision } = await runDoor({
      keys,
      headers: header(token),
      method: 'HEAD',
    });
    expect(decision.kind).toBe('list');
  });
});

describe('what a refusal logs', () => {
  it('holds one reason code and nothing a person could be found by', async () => {
    const token = await signed(pair, { email: 'someone.else@example.com' });
    const { logs } = await runDoor({ keys, headers: header(token) });
    expect(logs).toEqual([
      { event: 'door-list', outcome: 'refused', reason: 'email-not-allowed' },
    ]);
    const text = JSON.stringify(logs);
    for (const secret of [token, 'someone.else', AUDIENCE, TEAM, 'Ana']) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('what the door list does when the workshop or the list cannot be built', () => {
  const entry = async () => ({
    headers: header(await signed(pair, { email: ALLOWED })),
  });

  it('answers a request with no token 404 and never reads the workshop facts', async () => {
    const { decision, workshopReads, reads } = await runDoor({
      keys,
      workshop: () => {
        throw new Error('expected one workshop, found 0');
      },
    });
    expect(decision).toEqual({ kind: 'refuse', reason: 'no-header' });
    expect(workshopReads.count).toBe(0);
    expect(reads.count).toBe(0);
  });

  it('answers a valid token 503 when the workshop facts cannot be read', async () => {
    const { decision, logs } = await runDoor({
      keys,
      ...(await entry()),
      workshop: () => {
        throw new Error('expected one workshop, found 2');
      },
    });
    expect(decision).toEqual({ kind: 'unreadable' });
    expect(logs).toEqual([{ event: 'door-list', outcome: 'unreadable' }]);
  });

  it('answers a valid token 503 when building the list throws', async () => {
    const { decision, logs } = await runDoor({
      keys,
      ...(await entry()),
      workshop: () => ({ ...WORKSHOP, zone: 'Not/AZone' }),
    });
    expect(decision).toEqual({ kind: 'unreadable' });
    expect(logs).toEqual([{ event: 'door-list', outcome: 'unreadable' }]);
  });
});
