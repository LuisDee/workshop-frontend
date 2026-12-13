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

export function wireIntro(reducedMotion: boolean) {
  const frame = document.querySelector<HTMLElement>('[data-intro]');
  const video = frame?.querySelector('video');
  const button = frame?.querySelector<HTMLButtonElement>('.playbtn');
  const sound = frame?.querySelector<HTMLButtonElement>('[data-sound]');
  if (!frame || !video || !button) return;
  button.addEventListener('click', () => {
    video.play().catch(() => undefined);
  });
  const showSound = () => {
    if (!sound) return;
    sound.setAttribute('aria-pressed', String(!video.muted));
    sound.textContent = video.muted ? 'Sound on' : 'Sound off';
  };
  if (sound) sound.hidden = false;
  sound?.addEventListener('click', () => {
    video.muted = !video.muted;
  });
  video.addEventListener('volumechange', showSound);
  showSound();
  video.addEventListener('play', () => {
    frame.classList.add('playing');
  });
  video.addEventListener('pause', () => {
    if (video.currentTime === 0) frame.classList.remove('playing');
  });
  if (reducedMotion) return;
  video.loop = true;
  new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) startWhenReady(video);
      else video.pause();
    },
    { threshold: 0.5 },
  ).observe(video);
}
