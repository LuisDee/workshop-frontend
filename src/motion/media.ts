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
  video.removeAttribute('controls');
  video.tabIndex = -1;
  button.addEventListener('click', () => {
    if (video.paused) video.play().catch(() => undefined);
    else video.pause();
  });
  const labelButton = () => {
    button.setAttribute(
      'aria-label',
      video.paused ? 'Play the intro video' : 'Pause the intro video',
    );
  };
  const showSound = () => {
    if (!sound) return;
    sound.setAttribute('aria-pressed', String(!video.muted));
    const text = sound.querySelector('[data-sound-text]');
    if (text) text.textContent = video.muted ? 'Sound on' : 'Sound off';
  };
  if (sound) sound.hidden = false;
  sound?.addEventListener('click', () => {
    video.muted = !video.muted;
  });
  video.addEventListener('volumechange', showSound);
  showSound();
  video.addEventListener('play', () => {
    frame.classList.add('playing');
    labelButton();
  });
  video.addEventListener('pause', () => {
    frame.classList.remove('playing');
    labelButton();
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
