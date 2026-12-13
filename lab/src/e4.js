import {
  boot,
  gsap,
  ScrollTrigger,
  splitChars,
  pinScene,
  playReel,
  freeze,
} from './shared.js';

document.documentElement.classList.add('js');

const intro = document.querySelector('.intro');
const iv = intro.querySelector('video');
intro.querySelector('.playbtn').addEventListener('click', () => {
  iv.play().catch(() => {});
});
iv.addEventListener('play', () => intro.classList.add('playing'));
iv.addEventListener('pause', () => {
  if (iv.currentTime === 0) intro.classList.remove('playing');
});

const pill = document.querySelector('.pill');
const bigbuy = document.querySelector('.bigbuy');
new IntersectionObserver(
  ([e]) => pill.classList.toggle('away', e.isIntersecting),
  { threshold: 1 },
).observe(bigbuy);

function par(el, from, to, trigger, start, end) {
  const tw = gsap.fromTo(
    el,
    { yPercent: from },
    {
      yPercent: to,
      ease: 'none',
      scrollTrigger: { trigger, start, end, scrub: true },
    },
  );
  if (freeze !== null) {
    tw.scrollTrigger.kill();
    tw.progress(freeze).pause();
  }
}

boot(() => {
  document.querySelectorAll('.reel').forEach(playReel);
  document.querySelectorAll('[data-par]').forEach((el) => {
    const [from, to] = el.dataset.par.split(',').map(Number);
    const host = el.closest('[data-par-host]') || el.parentElement;
    par(
      el,
      from,
      to,
      host,
      host.hasAttribute('data-par-top') ? 'top top' : 'top bottom',
      'bottom top',
    );
  });

  if (freeze === null) {
    // hero: title letters rise out of a mask, then the facts (A, B)
    const t = splitChars('.titleblock h1');
    gsap.from(t.chars, {
      yPercent: 115,
      duration: 0.9,
      ease: 'power4.out',
      stagger: 0.02,
    });
    gsap.from('.titleblock .date, .titleblock .hosts', {
      y: 24,
      opacity: 0,
      duration: 0.6,
      stagger: 0.15,
      delay: 0.7,
    });
    gsap.from('.cards li', {
      y: 30,
      opacity: 0,
      duration: 0.7,
      stagger: 0.1,
      delay: 1.0,
      ease: 'power3.out',
    });
    // hero video grows a little as it scrolls away (D)
    gsap.to('.hero video', {
      scale: 1.12,
      ease: 'none',
      scrollTrigger: {
        trigger: '.hero',
        start: 'top top',
        end: 'bottom top',
        scrub: true,
      },
    });
    // sections slide up as they arrive (A, B, D)
    const rise = (targets, trigger, extra = {}) =>
      gsap.from(targets, {
        y: 46,
        opacity: 0,
        duration: 0.8,
        ease: 'power3.out',
        stagger: 0.12,
        scrollTrigger: { trigger, start: 'top 82%', once: true },
        ...extra,
      });
    rise('.bandin > *', '.band');
    rise('.intro', '.introsec');
    rise('.lead > *', '.lead');
    rise('.contact > *, .pills a', '.contact');
  }

  const scene = document.querySelector('[data-scene]');
  const dots = [...scene.querySelectorAll('.dots i')];
  const glow = scene.querySelector('.glow');
  const spots = [
    [-12, 8],
    [14, -6],
    [-8, -10],
    [12, 10],
    [-14, 4],
    [10, -8],
  ];
  gsap.set(glow, { xPercent: -50, yPercent: -50 });
  pinScene(scene, (tl, items) => {
    items.forEach((item, i) => {
      const chars = splitChars(item.querySelector('.t')).chars;
      gsap.set(item, { autoAlpha: i === 0 ? 1 : 0 });
      const at = i * 3;
      if (i > 0) {
        tl.set(items[i - 1], { autoAlpha: 0 }, at);
        tl.set(item, { autoAlpha: 1 }, at);
      }
      tl.set(dots, { backgroundColor: 'rgba(255,255,255,.28)' }, at);
      tl.set(dots[i], { backgroundColor: '#fff' }, at);
      tl.to(
        glow,
        {
          xPercent: spots[i][0] - 50,
          yPercent: spots[i][1] - 50,
          scale: 0.9 + (i % 3) * 0.2,
          duration: 1.2,
        },
        at,
      );
      if (i > 0)
        tl.fromTo(
          item.querySelector('.n'),
          { opacity: 0, x: -16 },
          { opacity: 1, x: 0, duration: 0.5 },
          at,
        );
      if (i > 0)
        tl.fromTo(
          chars,
          { yPercent: 110 },
          { yPercent: 0, duration: 0.6, stagger: 0.02, ease: 'power3.out' },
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
