/**
 * Footer links are plain links to the policy pages. When script runs, a link
 * whose dialog is on the page opens that dialog instead. Escape and the close
 * button close it, a press on the dim backdrop closes it, and focus goes back
 * to the link that opened it (Safari does not focus a link on click, so the
 * browser's own restore cannot be trusted).
 */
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
        link.focus();
      },
      { once: true },
    );
  });
}

for (const dialog of document.querySelectorAll<HTMLDialogElement>(
  'dialog.sheet',
)) {
  dialog.addEventListener('click', (event) => {
    const target = event.target;
    if (
      target === dialog ||
      (target instanceof Element && target.closest('[data-close]'))
    ) {
      dialog.close();
    }
  });
}
