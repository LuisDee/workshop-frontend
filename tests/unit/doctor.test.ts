import { expect, test } from 'vitest';
import { lockMismatches } from '../../scripts/doctor.mjs';

const lock = {
  packages: {
    '': { version: '0.0.1' },
    'node_modules/a': { version: '1.0.0' },
    'node_modules/b': { version: '2.0.0' },
    'node_modules/native': { version: '3.0.0', optional: true },
  },
};

test('accepts an install that matches, ignoring absent optional packages', () => {
  const installed = {
    packages: {
      'node_modules/a': { version: '1.0.0' },
      'node_modules/b': { version: '2.0.0' },
    },
  };
  expect(lockMismatches(lock, installed)).toEqual([]);
});

test('reports a missing package and a version drift', () => {
  const installed = { packages: { 'node_modules/a': { version: '1.0.1' } } };
  expect(lockMismatches(lock, installed)).toEqual([
    'node_modules/a 1.0.1 != 1.0.0',
    'node_modules/b missing',
  ]);
});
