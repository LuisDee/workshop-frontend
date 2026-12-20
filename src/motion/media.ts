function startWhenReady(video: HTMLVideoElement) {
  const start = () => {
    video.play().catch(() => undefined);
  };
  video.preload = 'auto';
  if (video.readyState >= 1) start();
  else video.addEventListener('loadedmetadata', start, { once: true });
}

/**
 * The first frame of a 2.6 MB clip would count as the page's largest paint.
 * The poster shows until the page has loaded, then the clip starts.
 */
function afterLoad(run: () => void) {
  const later = () => {
    window.setTimeout(run, 1200);
  };
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
}

/** A clip hidden by the layout (the extra hero clips on a phone) is not fetched. */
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
