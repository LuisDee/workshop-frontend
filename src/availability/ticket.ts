import type { Tier } from '../stripe/model';

const byTestId = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

export function ticket(element: HTMLElement) {
  const { deadline, standardNote, standardAmount, fullNote } = element.dataset;
  const end = Number(deadline) * 1000;
  const hero = byTestId('buy-link');
  const card = byTestId('buy-link-ticket');
  const fallback = byTestId('standard-fallback');
  const price = byTestId('price-today');
  const amount = price?.querySelector('span');
  const note = byTestId('sale-note');
  const sentence = byTestId('workshop-early-bird');
  if (
    !hero ||
    !card ||
    !price ||
    !amount ||
    !note ||
    !deadline ||
    !standardNote ||
    !standardAmount
  )
    return;
  const early =
    price.dataset.tier === 'early'
      ? {
          href: hero.getAttribute('href'),
          amount: amount.textContent,
          note: note.textContent,
          sentence: sentence?.textContent,
        }
      : undefined;
  const standardHref =
    fallback?.getAttribute('href') ??
    (early ? null : hero.getAttribute('href'));

  const update = (tier?: Tier | 'unknown') => {
    const expired = Date.now() > end;
    // The reserve can move back to early if the lifetime cap still has room.
    const restore = tier === 'early' && early;
    const useStandard =
      expired ||
      tier === 'standard' ||
      (price.dataset.tier === 'standard' && !restore);
    const href = useStandard ? standardHref : early?.href;
    if (fallback?.parentElement)
      fallback.parentElement.hidden = useStandard || tier !== 'unknown';
    if (!href) return;
    const next = useStandard ? 'standard' : 'early';
    // Leave the server's links alone until the ticket really changes.
    if (price.dataset.tier !== next) {
      hero.setAttribute('href', href);
      card.setAttribute('href', href);
      price.dataset.tier = next;
      if (document.documentElement.dataset.sale !== 'draft')
        document.documentElement.dataset.sale = useStandard
          ? 'on-sale'
          : 'early';
      amount.textContent = useStandard ? standardAmount : (early?.amount ?? '');
      note.textContent = useStandard ? standardNote : (early?.note ?? '');
    }
    if (sentence) {
      const text = expired
        ? undefined
        : useStandard
          ? fullNote
          : early?.sentence;
      sentence.textContent = text ?? '';
      sentence.hidden = !text;
    }
  };
  const checkDeadline = () => {
    const delay = end - Date.now() + 1;
    if (delay > 0) setTimeout(checkDeadline, Math.min(delay, 2_147_483_647));
    else update();
  };
  checkDeadline();
  return update;
}
