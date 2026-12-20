function startWhenReady(video: HTMLVideoElement) {
  const start = () => {
    video.play().catch(() => undefined);
  };
  video.preload = 'auto';
  if (video.readyState >= 1) start();
  else video.addEventListener('loadedmetadata', start, { once: true });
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
        startWhenReady(video);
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
