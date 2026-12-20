import type { Scene } from '../registry';

function need(root: Element, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`scene markup is missing ${selector}`);
  return found;
}

const CARD_AHEAD_PX = 110;
const CARD_RATE = 0.1;

/**
 * The footage frame trails the page (down by up to 22% of its height) and
 * the title card runs a little ahead of it, easing out at 110px.
 */
export const heroParallax: Scene = {
  name: 'hero-parallax',
  track: '[data-scene="hero-parallax"]',
  start: 'top top',
  end: 'bottom top',
  scrub: true,
  build(tl, root) {
    const card = need(root, '[data-card]');
    const travel = { p: 0 };
    tl.fromTo(
      need(root, '[data-reel]'),
      { yPercent: 0 },
      { yPercent: 22, duration: 1 },
      0,
    ).to(
      travel,
      {
        p: 1,
        duration: 1,
        onUpdate: () => {
          const scrolled = travel.p * root.offsetHeight;
          const ahead =
            CARD_AHEAD_PX *
            (1 - Math.exp((-CARD_RATE * scrolled) / CARD_AHEAD_PX));
          card.style.translate = `0 ${(-ahead).toFixed(2)}px`;
        },
      },
      0,
    );
  },
};

/** The "What to expect" heading lags the page by up to 16px. */
export const expectDrift: Scene = {
  name: 'expect-drift',
  track: '[data-scene="expect-drift"]',
  start: 'top bottom',
  end: 'bottom top',
  scrub: true,
  rest: 0.5,
  build(tl, root) {
    tl.fromTo(root, { y: -16 }, { y: 16, duration: 1 }, 0);
  },
};

const MEDIA_TRAVEL = 8;

/** The footage moves inside its frame: 8% of its height each way, scaled up so the frame stays full. */
export const ticketsParallax: Scene = {
  name: 'tickets-parallax',
  track: '[data-scene="tickets-parallax"]',
  start: 'top bottom',
  end: 'bottom top',
  scrub: true,
  rest: 0.5,
  build(tl, root) {
    const scale = 1 + (2 * MEDIA_TRAVEL + 1) / 100;
    tl.fromTo(
      need(root, 'video'),
      { scale, yPercent: -MEDIA_TRAVEL },
      { scale, yPercent: MEDIA_TRAVEL, duration: 1 },
      0,
    );
  },
};
