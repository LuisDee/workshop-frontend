export interface Scene {
  name: string;
  track: string;
  build: (tl: gsap.core.Timeline, root: HTMLElement) => void;
}

const scenes = new Map<string, Scene>();

export function register(scene: Scene): void {
  if (scene.name.trim() === '') {
    throw new Error('A motion scene needs a name');
  }
  if (scenes.has(scene.name)) {
    throw new Error(`Motion scene "${scene.name}" is already registered`);
  }
  scenes.set(scene.name, scene);
}

export function allScenes(): Scene[] {
  return [...scenes.values()];
}

export function clearScenes(): void {
  scenes.clear();
}
