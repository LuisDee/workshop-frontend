import { expect, test } from 'vitest';
import config from '../../playwright.config';

const PINNED_E2E_PROJECTS = [
  'offline-desktop',
  'firefox-desktop',
  'phone-iphone-17e',
  'phone-iphone-17e-in-app',
  'phone-iphone-17',
  'phone-iphone-17-in-app',
  'phone-iphone-17-pro-max',
  'phone-iphone-17-pro-max-in-app',
  'phone-galaxy-s24',
];

test('the e2e run covers exactly the pinned desktop and phone projects', () => {
  const names = (config.projects ?? [])
    .filter(({ testDir }) => testDir === 'tests/e2e')
    .map(({ name }) => name);
  expect(names).toEqual(PINNED_E2E_PROJECTS);
});
