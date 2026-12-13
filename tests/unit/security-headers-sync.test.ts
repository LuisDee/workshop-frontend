import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SECURITY_HEADERS, withSecurityHeaders } from '../../src/headers';

function wildcardBlock(): Record<string, string> {
  const lines = readFileSync('public/_headers', 'utf8').split('\n');
  const start = lines.findIndex((line) => line === '/*');
  const found: Record<string, string> = {};
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith(' ')) break;
    const at = line.indexOf(':');
    found[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
  }
  return found;
}

describe('security headers', () => {
  it('public/_headers and the Worker constant carry the same five headers', () => {
    const expected = Object.fromEntries(
      Object.entries(SECURITY_HEADERS).map(([name, value]) => [
        name.toLowerCase(),
        value,
      ]),
    );
    expect(wildcardBlock()).toEqual(expected);
  });

  it('adds all five to a plain response', () => {
    const response = withSecurityHeaders(new Response('x', { status: 404 }));
    expect(response.status).toBe(404);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(response.headers.get(name)).toBe(value);
    }
  });

  it('keeps a header the response already has, once', () => {
    const response = withSecurityHeaders(
      new Response('x', { headers: { 'x-content-type-options': 'nosniff' } }),
    );
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('copes with immutable headers', () => {
    const base = Response.redirect('https://example.com/', 302);
    const response = withSecurityHeaders(base);
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://example.com/');
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(response.headers.get(name)).toBe(value);
    }
  });
});
