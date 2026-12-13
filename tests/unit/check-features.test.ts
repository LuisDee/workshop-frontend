import { expect, test } from 'vitest';
import { missingFeatureFile } from '../../scripts/check-features.mjs';

const FEATURES = '.claude/skills/verify-workshop/features/';

test('names the features folder when a page changes alone', () => {
  expect(missingFeatureFile(['src/pages/index.astro'])).toContain(FEATURES);
});

test('names the features folder when a component changes alone', () => {
  expect(
    missingFeatureFile(['src/components/Hero.astro', 'README.md']),
  ).toContain(FEATURES);
});

test('passes when a feature file changes with the page', () => {
  expect(
    missingFeatureFile(['src/pages/index.astro', `${FEATURES}hero.md`]),
  ).toBeUndefined();
});

test('passes when nothing visible changed', () => {
  expect(
    missingFeatureFile(['src/lib/price.ts', 'scripts/gates.mjs']),
  ).toBeUndefined();
});
