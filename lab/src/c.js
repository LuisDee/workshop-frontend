import { boot, gsap, splitChars, pinScene, freeze } from './shared.js';

boot(() => {
  const num = document.querySelector('.num');
  const was = document.querySelector('.was s');
  if (freeze === null) {
    const o = { v: 65 };
    num.textContent = '65';
    gsap.to(o, {
      v: 50,
      duration: 1.4,
      delay: 0.6,
      ease: 'power3.inOut',
      onUpdate: () => (num.textContent = Math.round(o.v)),
    });
    gsap.from(was, { opacity: 0, duration: 0.4, delay: 1.8 });
    gsap.from('.title', {
      yPercent: 40,
      opacity: 0,
      duration: 0.8,
      ease: 'power4.out',
    });
    gsap.from('.ticket', { yPercent: 30, duration: 0.9, ease: 'power4.out' });
  }
  const scene = document.querySelector('[data-scene]');
  pinScene(scene, (tl, items) => {
    items.forEach((item, i) => {
      const chars = splitChars(item.querySelector('.t')).chars;
      gsap.set(item, { autoAlpha: i === 0 ? 1 : 0 });
      const at = i * 3;
      if (i > 0) {
        tl.set(items[i - 1], { autoAlpha: 0 }, at);
        tl.set(item, { autoAlpha: 1 }, at);
      }
      tl.fromTo(
        item.querySelector('.n'),
        { yPercent: 100, opacity: 0 },
        { yPercent: 0, opacity: 1, duration: 0.7, ease: 'power3.out' },
        at,
      );
      tl.fromTo(
        chars,
        { yPercent: 110 },
        { yPercent: 0, duration: 1, stagger: 0.03, ease: 'power3.out' },
        at,
      );
      if (i < items.length - 1) {
        tl.to(
          item.querySelector('.n'),
          { yPercent: -100, opacity: 0, duration: 0.6, ease: 'power3.in' },
          at + 2.2,
        );
        tl.to(
          chars,
          { yPercent: -110, duration: 0.8, stagger: 0.02, ease: 'power3.in' },
          at + 2.1,
        );
      }
    });
    tl.to({}, { duration: 1.6 });
  });
});
