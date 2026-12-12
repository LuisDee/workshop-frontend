import { expect, it } from 'vitest';
import { createSceneRegistry } from '../../src/motion/scenes';

it('every real scene has a unique, non-empty name', () => {
  const names = createSceneRegistry()
    .all()
    .map((scene) => scene.name);
  expect(names.length).toBeGreaterThan(0);
  expect(names.every((name) => name.trim() !== '')).toBe(true);
  expect(new Set(names).size).toBe(names.length);
});
