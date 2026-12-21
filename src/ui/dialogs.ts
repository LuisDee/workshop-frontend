for (const link of document.querySelectorAll<HTMLAnchorElement>(
  'a[data-open]',
)) {
  const dialog = document.getElementById(`m-${link.dataset.open ?? ''}`);
  if (!(dialog instanceof HTMLDialogElement)) continue;
  link.addEventListener('click', (event) => {
    event.preventDefault();
    dialog.showModal();
    const body = dialog.querySelector('.sheet__body');
    if (body) body.scrollTop = 0;
    dialog.addEventListener(
      'close',
      () => {
        // Safari does not focus a link on click, so the browser's own restore cannot be trusted.
        link.focus();
      },
      { once: true },
    );
  });
}

for (const dialog of document.querySelectorAll<HTMLDialogElement>(
  'dialog.sheet',
)) {
  let pressedOnBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedOnBackdrop = event.target === dialog;
  });
  dialog.addEventListener('click', (event) => {
    const target = event.target;
    if (
      (target === dialog && pressedOnBackdrop) ||
      (target instanceof Element && target.closest('[data-close]'))
    ) {
      dialog.close();
    }
  });
}
