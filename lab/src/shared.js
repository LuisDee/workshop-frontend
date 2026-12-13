import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger, SplitText);
export { gsap, ScrollTrigger, SplitText };

const params = new URLSearchParams(location.search);
export const freeze = params.has('freeze')
  ? Number(params.get('freeze'))
  : null;

if (params.has('safe'))
  document.documentElement.style.setProperty(
    '--sab',
    `${params.get('safe')}px`,
  );

export function boot(motion) {
  document.documentElement.classList.add('js');
  window.__lab = { gsap, ScrollTrigger };
  const mm = gsap.matchMedia();
  mm.add('(prefers-reduced-motion: no-preference)', () => {
    const lenis = new Lenis({ lerp: 0.12 });
    lenis.on('scroll', ScrollTrigger.update);
    const tick = (t) => lenis.raf(t * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    motion();
    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
    };
  });
}

export function pinScene(scene, build) {
  const items = [...scene.querySelectorAll('.item')];
  scene.classList.add('is-pinned');
  const tl = gsap.timeline({ defaults: { ease: 'none' } });
  build(tl, items);
  window.__lab.tl = tl;
  if (freeze !== null) {
    tl.progress(freeze).pause();
    return tl;
  }
  const track = document.createElement('div');
  track.className = 'track';
  track.style.height = `${(items.length * 0.7 + 1) * 100}svh`;
  scene.before(track);
  track.append(scene);
  ScrollTrigger.create({
    trigger: track,
    start: 'top top',
    end: 'bottom bottom',
    scrub: 0.6,
    animation: tl,
  });
  return tl;
}

export function splitChars(el) {
  return SplitText.create(el, {
    type: 'words,chars',
    mask: 'chars',
    wordsClass: 'sw',
  });
}

export function playReel(root, { offsets = false } = {}) {
  const vids = [...root.querySelectorAll('video')];
  vids.forEach((v) => {
    if (v.offsetParent === null && getComputedStyle(v).display === 'none')
      return;
    const start = () => {
      if (offsets && v.dataset.col) {
        const dur = v.duration || 5.5;
        v.currentTime = (Number(v.dataset.col) * dur) / 3;
      }
      v.play().catch(() => {});
    };
    if (v.dataset.lazy !== undefined) {
      new IntersectionObserver(
        (es, ob) => {
          if (es.some((e) => e.isIntersecting)) {
            v.preload = 'auto';
            start();
            ob.disconnect();
          }
        },
        { rootMargin: '-25% 0px' },
      ).observe(v);
    } else {
      v.preload = 'auto';
      if (v.readyState >= 1) start();
      else v.addEventListener('loadedmetadata', start, { once: true });
    }
  });
}
