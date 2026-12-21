import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { parseFreeze } from './freeze';
import { playLoops } from './media';
import type { Scene } from './registry';
import { createSceneRegistry } from './scenes';

declare global {
  interface Window {
    __motion?: { scenes: string[]; frozen: string | null };
  }
}

gsap.registerPlugin(ScrollTrigger);

const scenes = createSceneRegistry().all();
const freeze = parseFreeze(window.location.search);
if (freeze !== null && !scenes.some((scene) => scene.name === freeze.name)) {
  const message = `?freeze= names unknown scene "${freeze.name}". Registered: ${scenes.map((scene) => scene.name).join(', ')}`;
  console.error(message);
  throw new Error(message);
}

document.documentElement.classList.add('js');

function trackOf(scene: Scene): HTMLElement | null {
  return document.querySelector<HTMLElement>(scene.track);
}

function present(): { scene: Scene; root: HTMLElement }[] {
  return scenes.flatMap((scene) => {
    const root = trackOf(scene);
    return root === null ? [] : [{ scene, root }];
  });
}

function timelineOf(scene: Scene, root: HTMLElement) {
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'none' } });
  scene.build(tl, root);
  return tl;
}

function bound(
  value: Scene['start'],
  root: HTMLElement,
  fallback: string,
): string | (() => string) {
  if (typeof value === 'function') return () => value(root);
  return value ?? fallback;
}

function runFrozen(held: { name: string; progress: number }) {
  document.documentElement.classList.add('frozen');
  gsap.globalTimeline.pause();
  document.querySelectorAll('video').forEach((video) => {
    video.autoplay = false;
    video.pause();
    video.preload = 'none';
    if (video.poster !== '') {
      video.style.backgroundImage = `url("${video.poster}")`;
      video.style.backgroundSize = 'cover';
      video.style.backgroundPosition = 'center';
      video.removeAttribute('poster');
    }
  });
  const found = present();
  for (const { scene, root } of found) scene.prepare?.(root);
  for (const { scene, root } of found) {
    const progress =
      scene.name === held.name ? held.progress : (scene.rest ?? 0);
    timelineOf(scene, root).progress(1).progress(progress).pause();
  }
}

function runLive() {
  const mm = gsap.matchMedia();
  const conditions = {
    motion: '(prefers-reduced-motion: no-preference)',
    laptop: '(min-width: 1024px)',
  };
  mm.add(conditions, (context) => {
    if (context.conditions?.motion !== true) return;
    const lenis = new Lenis({ lerp: 0.12 });
    lenis.on('scroll', () => {
      ScrollTrigger.update();
    });
    const tick = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    const found = present();
    for (const { scene, root } of found) scene.prepare?.(root);
    const unfocus: (() => void)[] = [];
    for (const { scene, root } of found) {
      const animation = timelineOf(scene, root);
      const start = bound(scene.start, root, 'top top');
      if (scene.once === true) {
        const finish = () => {
          animation.progress(1);
        };
        root.addEventListener('focusin', finish);
        unfocus.push(() => {
          root.removeEventListener('focusin', finish);
        });
      }
      ScrollTrigger.create(
        scene.once === true
          ? { trigger: root, start, once: true, animation }
          : {
              trigger: root,
              start,
              end: bound(scene.end, root, 'bottom bottom'),
              scrub: scene.scrub ?? 0.6,
              animation,
            },
      );
    }
    playLoops();
    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
      unfocus.forEach((undo) => {
        undo();
      });
      for (const { scene, root } of found) scene.cleanup?.(root);
    };
  });
}

if (freeze === null) runLive();
else runFrozen(freeze);

window.__motion = {
  scenes: scenes.map((scene) => scene.name),
  frozen: freeze?.name ?? null,
};
