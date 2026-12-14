import type { Scene } from '../registry';

function need(root: Element, selector: string): Element {
  const found = root.querySelector(selector);
  if (found === null) throw new Error(`scene markup is missing ${selector}`);
  return found;
}

export const heroParallax: Scene = {
  name: 'hero-parallax',
  track: '[data-scene="hero-parallax"]',
  start: 'top top',
  end: 'bottom top',
  scrub: true,
  build(tl, root) {
    tl.fromTo(
      need(root, '[data-reel]'),
      { yPercent: 0 },
      { yPercent: 22, duration: 1 },
      0,
    ).fromTo(
      need(root, 'video'),
      { scale: 1 },
      { scale: 1.12, duration: 1 },
      0,
    );
  },
};

const swashes: [number, number][] = [
  [-18, 18],
  [22, -22],
  [-10, 26],
];

export const bandParallax: Scene = {
  name: 'band-parallax',
  track: '[data-scene="band-parallax"]',
  start: 'top bottom',
  end: 'bottom top',
  scrub: true,
  rest: 0.5,
  build(tl, root) {
    root.querySelectorAll('[data-swash]').forEach((swash, index) => {
      const [from, to] = swashes[index % swashes.length] ?? [0, 0];
      tl.fromTo(swash, { yPercent: from }, { yPercent: to, duration: 1 }, 0);
    });
  },
};
