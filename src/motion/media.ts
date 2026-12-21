// Events that count as a user gesture for media on phones and laptops. A
// finger's pointerdown and a swipe's touchend may not, so a refused retry
// stays armed for the next one.
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown'] as const;
const REDUCED = '(prefers-reduced-motion: reduce)';
const armed = new WeakSet<HTMLVideoElement>();

/**
 * A phone in Low Power Mode refuses to start a video by itself but lets a
 * touch start it. When `play()` is refused, each later gesture on the page
 * tries again until one starts the loop. Until then the poster shows. A
 * visitor who has since asked for reduced motion, or a clip that is now
 * hidden, is left on its poster.
 */
function retryOnGesture(video: HTMLVideoElement) {
  if (armed.has(video)) return;
  armed.add(video);
  const disarm = () => {
    armed.delete(video);
    GESTURES.forEach((name) => {
      document.removeEventListener(name, retry, true);
    });
  };
  const retry = () => {
    if (window.matchMedia(REDUCED).matches || video.offsetParent === null) {
      disarm();
      return;
    }
    video.play().then(disarm, () => undefined);
  };
  GESTURES.forEach((name) => {
    document.addEventListener(name, retry, { capture: true, passive: true });
  });
}

function startWhenReady(video: HTMLVideoElement) {
  const start = () => {
    video.play().catch(() => {
      retryOnGesture(video);
    });
  };
  video.preload = 'auto';
  if (video.readyState >= 1) start();
  else video.addEventListener('loadedmetadata', start, { once: true });
}

function afterLoad(run: () => void) {
  const later = () => {
    window.setTimeout(run, 1200);
  };
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
}

const LAPTOP = '(min-width: 1024px)';

export function playLoops() {
  window.matchMedia(LAPTOP).addEventListener('change', playLoops, {
    once: true,
  });
  document
    .querySelectorAll<HTMLVideoElement>('video[data-loop]')
    .forEach((video) => {
      if (video.offsetParent === null) return;
      if (video.dataset.loop !== 'lazy') {
        afterLoad(() => {
          startWhenReady(video);
        });
        return;
      }
      new IntersectionObserver(
        (entries, observer) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            startWhenReady(video);
            observer.disconnect();
          }
        },
        { rootMargin: '-25% 0px' },
      ).observe(video);
    });
}
