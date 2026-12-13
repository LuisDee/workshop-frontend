import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { headersForAllPaths } from '../../src/payments/fake-checkout/headers';

const file = readFileSync(
  path.resolve(import.meta.dirname, '../../public/_headers'),
  'utf8',
);

it('reads the headers every path gets from public/_headers and no others', () => {
  const names = headersForAllPaths(file).map(([name]) => name);
  expect(names).toEqual([
    'Content-Security-Policy',
    'Strict-Transport-Security',
    'X-Content-Type-Options',
    'Referrer-Policy',
    'Permissions-Policy',
  ]);
});

it('keeps a value that contains a colon whole', () => {
  expect(
    headersForAllPaths('/*\n  Link: <https://a.example/>; rel=preload\n'),
  ).toEqual([['Link', '<https://a.example/>; rel=preload']]);
});
