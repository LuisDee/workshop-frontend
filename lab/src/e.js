import { boot, gsap, freeze } from './shared.js';

document.documentElement.classList.add('js');

const intro = document.querySelector('.intro');
if (intro) {
  const v = intro.querySelector('video');
  intro.querySelector('.playbtn').addEventListener('click', () => {
    v.play().catch(() => {});
  });
  v.addEventListener('play', () => intro.classList.add('playing'));
  v.addEventListener('pause', () => {
    if (v.currentTime === 0) intro.classList.remove('playing');
  });
}

const pill = document.querySelector('.pill');
const bigbuy = document.querySelector('.bigbuy');
if (pill && bigbuy)
  new IntersectionObserver(
    ([e]) => pill.classList.toggle('away', e.isIntersecting),
    { threshold: 1 },
  ).observe(bigbuy);

const hero = document.querySelector('.hero video');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (hero && !still) {
  const play = () => hero.play().catch(() => {});
  if (hero.readyState >= 1) play();
  else hero.addEventListener('loadedmetadata', play, { once: true });
  const lazy = document.querySelectorAll('video[data-lazy]');
  lazy.forEach((v) =>
    new IntersectionObserver(
      (es, ob) => {
        if (es.some((e) => e.isIntersecting)) {
          v.preload = 'auto';
          v.play().catch(() => {});
          ob.disconnect();
        }
      },
      { rootMargin: '25% 0px' },
    ).observe(v),
  );
}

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
  document.querySelectorAll('[data-par]').forEach((el) => {
    const [from, to] = el.dataset.par.split(',').map(Number);
    const host = el.closest('[data-par-host]') || el.parentElement;
    const top = host.hasAttribute('data-par-top');
    par(el, from, to, host, top ? 'top top' : 'top bottom', 'bottom top');
  });
});
