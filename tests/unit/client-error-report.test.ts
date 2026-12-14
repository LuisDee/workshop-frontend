import { describe, expect, it } from 'vitest';
import { parseReport } from '../../src/errors/report';

const valid = { kind: 'script', message: 'boom', path: '/' };

describe('parseReport', () => {
  it('accepts the three kinds', () => {
    for (const kind of ['script', 'availability', 'video']) {
      expect(parseReport({ ...valid, kind })).toEqual({ ...valid, kind });
    }
  });

  it('copies only the allowlisted fields', () => {
    const report = parseReport({
      ...valid,
      email: 'a@b.c',
      userAgent: 'x',
      href: 'https://x.test/?a=1',
    });
    expect(report).toEqual(valid);
    expect(Object.keys(report ?? {}).sort()).toEqual([
      'kind',
      'message',
      'path',
    ]);
  });

  it('cuts a query string from the message', () => {
    expect(
      parseReport({
        ...valid,
        message: 'Failed to load https://x.test/a.js?token=abc123 now',
      })?.message,
    ).toBe('Failed to load https://x.test/a.js');
  });

  it('keeps only the pathname of the path', () => {
    expect(parseReport({ ...valid, path: '/a/b?x=1#frag' })?.path).toBe('/a/b');
    expect(parseReport({ ...valid, path: '/a#frag' })?.path).toBe('/a');
  });

  it('trims and limits the message to 200 characters', () => {
    expect(parseReport({ ...valid, message: '  hi  ' })?.message).toBe('hi');
    expect(
      parseReport({ ...valid, message: 'x'.repeat(500) })?.message,
    ).toHaveLength(200);
  });

  it.each([
    ['not an object', 'boom'],
    ['null', null],
    ['an array', [valid]],
    ['an unknown kind', { ...valid, kind: 'analytics' }],
    ['a missing kind', { message: 'm', path: '/' }],
    ['a message that is not text', { ...valid, message: 4 }],
    ['an empty message', { ...valid, message: '   ' }],
    ['a message that is only a query', { ...valid, message: '?a=1' }],
    ['a path that is not a path', { ...valid, path: 'https://x.test/' }],
    ['a missing path', { kind: 'script', message: 'm' }],
  ])('refuses %s', (_name, body) => {
    expect(parseReport(body)).toBeUndefined();
  });
});
