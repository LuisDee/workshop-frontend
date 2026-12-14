import { createRegistry } from '../registry';
import { buyPill } from './buy-pill';
import { whatToExpect } from './expect';
import { bandParallax, heroParallax } from './parallax';
import { riseBand, riseContact, riseIntro, riseLead } from './rise';

export function createSceneRegistry() {
  const registry = createRegistry();
  for (const scene of [
    heroParallax,
    bandParallax,
    riseBand,
    riseIntro,
    riseLead,
    whatToExpect,
    riseContact,
    buyPill,
  ]) {
    registry.register(scene);
  }
  return registry;
}
