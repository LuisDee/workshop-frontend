import {
  boot,
  gsap,
  ScrollTrigger,
  splitChars,
  pinScene,
  playReel,
  freeze,
} from './shared.js';

const arr = new URLSearchParams(location.search).get('arr') || '4';
const hero = document.querySelector('.hero');
hero.dataset.arr = arr;
addEventListener('keydown', (e) => {
  if (/^[1-4]$/.test(e.key)) hero.dataset.arr = e.key;
});

boot(() => {
  playReel(document.querySelector('.panel'));
  const vids = [...document.querySelectorAll('.dscene .vid video')];
  vids.forEach((v) => playReel({ querySelectorAll: () => [v] }));
  const chips = [...document.querySelectorAll('.w i')];
  if (freeze === null) {
    gsap.from(chips, {
      yPercent: 120,
      duration: 0.8,
      ease: 'power4.out',
      stagger: 0.12,
    });
    gsap.from('.meta > *', {
      y: 24,
      opacity: 0,
      duration: 0.6,
      stagger: 0.1,
      delay: 0.7,
    });
  }
  gsap.to('.panel video', {
    scale: 1.12,
    ease: 'none',
    scrollTrigger: {
      trigger: '.hero',
      start: 'top top',
      end: 'bottom top',
      scrub: true,
    },
  });

  const scene = document.querySelector('[data-scene]');
  pinScene(scene, (tl, items) => {
    gsap.set(vids[1], { autoAlpha: 0 });
    items.forEach((item, i) => {
      const chars = splitChars(item.querySelector('.t')).chars;
      gsap.set(item, { autoAlpha: i === 0 ? 1 : 0 });
      const at = i * 3;
      if (i > 0) {
        tl.set(items[i - 1], { autoAlpha: 0 }, at);
        tl.set(item, { autoAlpha: 1 }, at);
      }
      if (i === 3) {
        tl.set(vids[0], { autoAlpha: 0 }, at);
        tl.set(vids[1], { autoAlpha: 1 }, at);
      }
      tl.fromTo(
        chars,
        { yPercent: 110 },
        {
          yPercent: 0,
          duration: 0.6,
          stagger: 0.02,
          ease: 'power3.out',
        },
        at,
      );
      if (i < items.length - 1)
        tl.to(
          chars,
          { yPercent: -110, duration: 0.5, stagger: 0.015, ease: 'power3.in' },
          at + 2.0,
        );
    });
    tl.to({}, { duration: 1.6 });
  });
});
