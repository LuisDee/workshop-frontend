export interface Scene {
  name: string;
  track: string;
  start?: string | ((root: HTMLElement) => string);
  end?: string | ((root: HTMLElement) => string);
  scrub?: number | boolean;
  once?: boolean;
  rest?: number;
  prepare?: (root: HTMLElement) => void;
  cleanup?: (root: HTMLElement) => void;
  build: (tl: gsap.core.Timeline, root: HTMLElement) => void;
}

export interface Registry {
  register: (scene: Scene) => void;
  all: () => Scene[];
}

export function createRegistry(): Registry {
  const scenes = new Map<string, Scene>();
  return {
    register(scene) {
      if (scene.name.trim() === '') {
        throw new Error('A motion scene needs a name');
      }
      if (scenes.has(scene.name)) {
        throw new Error(`Motion scene "${scene.name}" is already registered`);
      }
      scenes.set(scene.name, scene);
    },
    all: () => [...scenes.values()],
  };
}
