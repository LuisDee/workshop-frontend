import { SplitText } from 'gsap/SplitText';
import {
  GLOW_SECONDS,
  STEP_SECONDS,
  TAIL_SECONDS,
} from '../../lib/expect-timing';
import type { Scene } from '../registry';

const SPOTS: [number, number][] = [
  [-12, 8],
  [14, -6],
  [-8, -10],
  [12, 10],
  [-14, 4],
  [10, -8],
];
const DIM = 'rgba(255,255,255,.28)';
const LAPTOP = '(min-width: 1024px)';
const ROW_DIM = 0.62;
const ROW_SHIFT = 14;

function need(root: Element, selector: string): Element {
  const found = root.querySelector(selector);
  if (found === null) throw new Error(`expect scene is missing ${selector}`);
  return found;
}

export const whatToExpect: Scene = {
  name: 'expect',
  track: '[data-scene="expect"]',
  prepare(root) {
    root.style.setProperty(
      '--steps',
      String(root.querySelectorAll('[data-step]').length),
    );
    root.classList.add('is-pinned');
    const laptop = window.matchMedia(LAPTOP);
    if (laptop.matches) root.classList.add('is-rail');
    laptop.addEventListener(
      'change',
      () => {
        window.location.reload();
      },
      { once: true },
    );
  },
  build(tl, root) {
    if (root.classList.contains('is-rail')) {
      buildRail(tl, root);
      return;
    }
    const items = [...root.querySelectorAll<HTMLElement>('[data-step]')];
    const dots = [...root.querySelectorAll('[data-dot]')];
    const glow = need(root, '[data-glow]');
    if (dots.length !== items.length) {
      throw new Error('expect scene needs one rail dot for each step');
    }
    items.forEach((item, i) => {
      const chars = SplitText.create(need(item, '[data-title]'), {
        type: 'words,chars',
        mask: 'chars',
        aria: 'none',
        wordsClass: 'split-word',
      }).chars;
      tl.set(item, { autoAlpha: i === 0 ? 1 : 0 }, 0);
      const at = i * STEP_SECONDS;
      const [x, y] = SPOTS[i % SPOTS.length] ?? [0, 0];
      if (i > 0) {
        tl.set(
          items[i - 1] ?? item,
          { autoAlpha: 0, immediateRender: false },
          at,
        );
        tl.set(item, { autoAlpha: 1, immediateRender: false }, at);
      }
      tl.set(dots, { backgroundColor: DIM, immediateRender: false }, at);
      const dot = dots[i];
      if (dot) {
        tl.set(dot, { backgroundColor: '#fff', immediateRender: false }, at);
      }
      tl.to(
        glow,
        {
          xPercent: x,
          yPercent: y,
          scale: 0.9 + (i % 3) * 0.2,
          duration: GLOW_SECONDS,
        },
        at,
      );
      if (i > 0) {
        tl.fromTo(
          need(item, '[data-n]'),
          { opacity: 0, x: -16 },
          { opacity: 1, x: 0, duration: 0.5 },
          at,
        );
        tl.fromTo(
          chars,
          { yPercent: 110 },
          { yPercent: 0, duration: 0.6, stagger: 0.02, ease: 'power3.out' },
          at,
        );
      }
      if (i < items.length - 1) {
        tl.to(
          chars,
          { yPercent: -110, duration: 0.5, stagger: 0.015, ease: 'power3.in' },
          at + 2,
        );
      }
    });
    tl.to({}, { duration: TAIL_SECONDS });
  },
};

function buildRail(tl: gsap.core.Timeline, root: HTMLElement) {
  const items = [...root.querySelectorAll<HTMLElement>('[data-step]')];
  const dots = [...root.querySelectorAll('[data-dot]')];
  const glow = need(root, '[data-glow]');
  if (dots.length !== items.length) {
    throw new Error('expect scene needs one rail dot for each step');
  }
  items.forEach((_item, i) => {
    const at = i * STEP_SECONDS;
    const [x, y] = SPOTS[i % SPOTS.length] ?? [0, 0];
    items.forEach((row, j) => {
      const lit = j === i;
      const state = { opacity: lit ? 1 : ROW_DIM, x: lit ? ROW_SHIFT : 0 };
      if (i === 0) tl.set(row, state, 0);
      else tl.to(row, { ...state, duration: 0.5, ease: 'power2.out' }, at);
    });
    tl.set(dots, { backgroundColor: DIM, immediateRender: false }, at);
    const dot = dots[i];
    if (dot) {
      tl.set(dot, { backgroundColor: '#fff', immediateRender: false }, at);
    }
    tl.to(
      glow,
      {
        xPercent: x,
        yPercent: y,
        scale: 0.9 + (i % 3) * 0.2,
        duration: GLOW_SECONDS,
      },
      at,
    );
  });
  tl.to({}, { duration: TAIL_SECONDS });
}
