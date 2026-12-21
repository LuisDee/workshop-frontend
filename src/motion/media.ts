const GESTURES = ['pointerdown', 'touchend', 'keydown'] as const;

/**
 * A phone in Low Power Mode refuses to start a video by itself but lets a
 * touch start it. When `play()` is refused, the first touch or key press on
 * the page starts the loop. Until then the poster shows.
 */
function retryOnGesture(video: HTMLVideoElement) {
  const retry = () => {
    GESTURES.forEach((name) => {
      document.removeEventListener(name, retry, true);
    });
    video.play().catch(() => undefined);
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
