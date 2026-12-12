import {
  boot,
  gsap,
  ScrollTrigger,
  splitChars,
  pinScene,
  freeze,
} from './shared.js';

boot(() => {
  const sp = [...document.querySelectorAll('.w1, .w3')].map((w) =>
    splitChars(w),
  );
  if (freeze === null) {
    gsap.from(
      sp.flatMap((s) => s.chars),
      { yPercent: 115, duration: 0.9, ease: 'power4.out', stagger: 0.03 },
    );
    gsap.from('.knock', {
      clipPath: 'inset(0 100% 0 0)',
      duration: 1.1,
      ease: 'power4.inOut',
      delay: 0.3,
    });
    gsap.from('.meta > *', {
      y: 24,
      opacity: 0,
      duration: 0.6,
      stagger: 0.1,
      delay: 0.8,
    });
  }
  gsap.to('.film video', {
    scale: 1.18,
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
    items.forEach((item, i) => {
      const chars = splitChars(item.querySelector('.t')).chars;
      gsap.set(item, { autoAlpha: i === 0 ? 1 : 0 });
      const at = i * 3;
      if (i > 0) {
        tl.set(items[i - 1], { autoAlpha: 0 }, at);
        tl.set(item, { autoAlpha: 1 }, at);
      }
      tl.fromTo(
        chars,
        { yPercent: 110, color: '#ff3b1f' },
        {
          yPercent: 0,
          color: '#f2efe6',
          duration: 1,
          stagger: 0.03,
          ease: 'power3.out',
        },
        at,
      );
      if (i < items.length - 1)
        tl.to(
          chars,
          { yPercent: -110, duration: 0.8, stagger: 0.02, ease: 'power3.in' },
          at + 2.1,
        );
    });
    tl.to({}, { duration: 1.6 });
  });
});

if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.querySelector('.film video').pause();
}
