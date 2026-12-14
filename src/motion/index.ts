import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { parseFreeze } from './freeze';
import { playLoops, wireIntro } from './media';
import type { Scene } from './registry';
import { createSceneRegistry } from './scenes';

declare global {
  interface Window {
    __motion?: { scenes: string[]; frozen: string | null };
  }
}

gsap.registerPlugin(ScrollTrigger);
gsap.registerPlugin(SplitText);

const scenes = createSceneRegistry().all();
const freeze = parseFreeze(window.location.search);
if (freeze !== null && !scenes.some((scene) => scene.name === freeze.name)) {
  const message = `?freeze= names unknown scene "${freeze.name}". Registered: ${scenes.map((scene) => scene.name).join(', ')}`;
  console.error(message);
  throw new Error(message);
}

document.documentElement.classList.add('js');
wireIntro(
  freeze !== null ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
);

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

function runFrozen(held: { name: string; progress: number }) {
  gsap.globalTimeline.pause();
  document.querySelectorAll('video').forEach((video) => {
    video.autoplay = false;
    video.pause();
    video.currentTime = 0;
  });
  document
    .querySelectorAll<HTMLVideoElement>('video[preload="none"][poster]')
    .forEach((video) => {
      const frame = video.parentElement;
      if (frame === null) return;
      frame.style.background = `#000 url("${video.poster}") center / contain no-repeat`;
      video.style.visibility = 'hidden';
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
  mm.add('(prefers-reduced-motion: no-preference)', () => {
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
    for (const { scene, root } of found) {
      const animation = timelineOf(scene, root);
      const start = scene.start ?? 'top top';
      if (scene.once === true) {
        root.addEventListener('focusin', () => {
          animation.progress(1);
        });
      }
      ScrollTrigger.create(
        scene.once === true
          ? { trigger: root, start, once: true, animation }
          : {
              trigger: root,
              start,
              end: scene.end ?? 'bottom bottom',
              scrub: scene.scrub ?? 0.6,
              animation,
            },
      );
    }
    playLoops();
    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
    };
  });
}

if (freeze === null) runLive();
else runFrozen(freeze);

window.__motion = {
  scenes: scenes.map((scene) => scene.name),
  frozen: freeze?.name ?? null,
};
