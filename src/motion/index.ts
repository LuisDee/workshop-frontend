import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { parseFreeze } from './freeze';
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

function trackOf(scene: Scene): HTMLElement | null {
  return document.querySelector<HTMLElement>(scene.track);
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
  for (const scene of scenes) {
    const root = trackOf(scene);
    if (root === null) continue;
    const progress = scene.name === held.name ? held.progress : 0;
    timelineOf(scene, root).progress(progress).pause();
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
    for (const scene of scenes) {
      const root = trackOf(scene);
      if (root === null) continue;
      ScrollTrigger.create({
        trigger: root,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.6,
        animation: timelineOf(scene, root),
      });
    }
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
