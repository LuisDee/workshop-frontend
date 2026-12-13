export interface Scene {
  name: string;
  track: string;
  /** ScrollTrigger start. Default 'top top'. */
  start?: string;
  /** ScrollTrigger end. Default 'bottom bottom'. */
  end?: string;
  /** Scrub smoothing in seconds, or true for none. Default 0.6. */
  scrub?: number | boolean;
  /** Play the timeline once when `start` is reached, in place of scrubbing. */
  once?: boolean;
  /** Progress a frozen page gives this scene when another scene is held. Default 0. */
  rest?: number;
  /** Changes layout for a running scene. Not called with reduced motion. */
  prepare?: (root: HTMLElement) => void;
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
