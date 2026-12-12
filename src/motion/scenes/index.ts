import { createRegistry } from '../registry';
import { sample } from './sample';

export function createSceneRegistry() {
  const registry = createRegistry();
  registry.register(sample);
  return registry;
}
