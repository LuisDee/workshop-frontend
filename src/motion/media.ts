function startWhenReady(video: HTMLVideoElement) {
  const start = () => {
    video.play().catch(() => undefined);
  };
  video.preload = 'auto';
  if (video.readyState >= 1) start();
  else video.addEventListener('loadedmetadata', start, { once: true });
}

export function playLoops() {
  document
    .querySelectorAll<HTMLVideoElement>('video[data-loop]')
    .forEach((video) => {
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

export function keepFocusedControlsInView() {
  document.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLVideoElement)) return;
    if (!target.hasAttribute('controls')) return;
    const box = target.getBoundingClientRect();
    if (box.top >= 0 && box.bottom <= window.innerHeight) return;
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
}
