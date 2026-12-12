import {
  boot,
  gsap,
  ScrollTrigger,
  splitChars,
  pinScene,
  freeze,
} from './shared.js';

boot(() => {
  const words = [...document.querySelectorAll('.stack .w')];
  const heroSplits = words.map((w) => splitChars(w));
  if (freeze === null) {
    gsap.from(
      heroSplits.flatMap((s) => s.chars),
      { yPercent: 115, duration: 0.9, ease: 'power4.out', stagger: 0.03 },
    );
    gsap.fromTo(
      '.w2 .slant',
      { skewX: 0 },
      { skewX: -12, duration: 1.1, ease: 'elastic.out(1,.5)', delay: 0.5 },
    );
    gsap.from('.meta > *', {
      y: 24,
      opacity: 0,
      duration: 0.6,
      stagger: 0.1,
      delay: 0.7,
    });
  }

  const colours = [
    '#0e0e0e',
    '#ff3b1f',
    '#f2efe6',
    '#0e0e0e',
    '#ff3b1f',
    '#0e0e0e',
  ];
  const ink = [
    '#f2efe6',
    '#0e0e0e',
    '#0e0e0e',
    '#f2efe6',
    '#0e0e0e',
    '#f2efe6',
  ];
  const scene = document.querySelector('[data-scene]');
  pinScene(scene, (tl, items) => {
    items.forEach((item, i) => {
      const t = item.querySelector('.t');
      const sp = splitChars(t);
      gsap.set(item, { autoAlpha: i === 0 ? 1 : 0 });
      const at = i * 3;
      if (i > 0) {
        tl.set(items[i - 1], { autoAlpha: 0 }, at);
        tl.set(item, { autoAlpha: 1 }, at);
        tl.set(scene, { backgroundColor: colours[i], color: ink[i] }, at);
      }
      tl.fromTo(
        sp.chars,
        { yPercent: 110 },
        { yPercent: 0, duration: 1, stagger: 0.03, ease: 'power3.out' },
        at,
      );
      tl.fromTo(
        item.querySelector('.n'),
        { opacity: 0 },
        { opacity: 1, duration: 0.5 },
        at,
      );
      if (i < items.length - 1)
        tl.to(
          sp.chars,
          { yPercent: -110, duration: 0.8, stagger: 0.02, ease: 'power3.in' },
          at + 2.1,
        );
    });
    tl.to({}, { duration: 1.6 });
  });
});
