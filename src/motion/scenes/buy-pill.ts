import type { Scene } from '../registry';

/** The sticky buy pill gives way while the big buy button is fully on screen. */
export const buyPill: Scene = {
  name: 'buy-pill',
  track: '[data-scene="buy-pill"]',
  start: 'bottom bottom',
  end: 'top top',
  scrub: true,
  build(tl) {
    const pill = document.querySelector('[data-pill]');
    if (pill === null) throw new Error('buy-pill scene needs [data-pill]');
    tl.to(pill, { autoAlpha: 0, duration: 0.04 }, 0).to(
      pill,
      { autoAlpha: 1, duration: 0.04 },
      0.96,
    );
  },
};
