import type { Scene } from '../registry';

export const sample: Scene = {
  name: 'sample',
  track: '[data-scene="sample"]',
  build(tl, root) {
    const bar = root.querySelector('[data-bar]');
    const card = root.querySelector('[data-card]');
    if (bar === null || card === null) {
      throw new Error('sample scene markup is missing');
    }
    tl.fromTo(
      bar,
      { scaleX: 0 },
      { scaleX: 1, ease: 'none', duration: 1 },
      0,
    ).fromTo(
      card,
      { xPercent: 0, rotate: 0 },
      { xPercent: 60, rotate: 6, ease: 'none', duration: 1 },
      0,
    );
  },
};
