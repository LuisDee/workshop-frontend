import { createRegistry } from '../registry';
import { whatToExpect } from './expect';
import { expectDrift, heroParallax, ticketsParallax } from './parallax';

export function createSceneRegistry() {
  const registry = createRegistry();
  for (const scene of [
    heroParallax,
    expectDrift,
    whatToExpect,
    ticketsParallax,
  ]) {
    registry.register(scene);
  }
  return registry;
}
