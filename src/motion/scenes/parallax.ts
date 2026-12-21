import type { Scene } from '../registry';

function need(root: Element, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`scene markup is missing ${selector}`);
  return found;
}

const REEL_TRAVEL_PERCENT = 22;
const CARD_AHEAD_PX = 110;
const CARD_RATE = 0.1;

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
      { yPercent: 0, scale: 1 },
      { yPercent: REEL_TRAVEL_PERCENT, scale: 1, duration: 1 },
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

const DRIFT_PX = 16;

export const expectDrift: Scene = {
  name: 'expect-drift',
  track: '[data-scene="expect-drift"]',
  start: 'top bottom',
  end: 'bottom top',
  scrub: true,
  rest: 0.5,
  build(tl, root) {
    tl.fromTo(root, { y: -DRIFT_PX }, { y: DRIFT_PX, duration: 1 }, 0);
  },
};

const MEDIA_TRAVEL = 8;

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
