import type { Scene } from '../registry';

/** The lit step's title sits on this line, as a fraction of the screen height. */
export const LIT_LINE = 0.4;
/** Steps that share a row take turns within this fraction of the screen height either side of the row. */
const ROW_SPREAD = 0.05;

const lines = new WeakMap<HTMLElement, number[]>();

function stepsOf(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-step]')];
}

/**
 * Where each step's title centre sits below the top of the list with every
 * step closed. The weights add up to 1, so opening a step never moves them.
 * Titles on one row cannot each sit on the line, so they take turns around it.
 */
function measure(root: HTMLElement): number[] {
  const items = stepsOf(root);
  const before = items.map((item) => item.style.getPropertyValue('--w'));
  items.forEach((item) => {
    item.style.setProperty('--w', '0');
  });
  const tallest = Math.max(
    0,
    ...items.map(
      (item) =>
        item.querySelector<HTMLElement>('.step__more > span')?.offsetHeight ??
        0,
    ),
  );
  root.style.setProperty('--h', `${String(tallest)}px`);
  const top = root.getBoundingClientRect().top;
  const centres = items.map((item) => {
    const title = (
      item.querySelector('.step__t') ?? item
    ).getBoundingClientRect();
    return title.top + title.height / 2 - top;
  });
  items.forEach((item, i) => {
    item.style.setProperty('--w', before[i] ?? '0');
  });
  const spread = window.innerHeight * ROW_SPREAD;
  const at = centres.map((y, i) => {
    const row = centres.flatMap((other, j) =>
      Math.abs(other - y) <= 1 ? [j] : [],
    );
    const column = row.indexOf(i);
    return y + (column - (row.length - 1) / 2) * spread;
  });
  lines.set(root, at);
  return at;
}

function linesOf(root: HTMLElement): number[] {
  return lines.get(root) ?? measure(root);
}

/** The weight of each step when the line is `progress` of the way from the first title to the last. */
export function weightsAt(at: readonly number[], progress: number): number[] {
  const last = at.length - 1;
  if (last < 1) return at.map(() => 1);
  const first = at[0] ?? 0;
  const end = at[last] ?? first;
  const line = first + progress * (end - first);
  let k = 0;
  while (k < last - 1 && (at[k + 1] ?? Infinity) <= line) k++;
  const from = at[k] ?? 0;
  const to = at[k + 1] ?? from + 1;
  const f = Math.max(0, Math.min(last, k + (line - from) / (to - from)));
  const i = Math.floor(f);
  // Each step holds for most of its stretch and hands over in the middle 40%.
  const t = Math.max(0, Math.min(1, (f - i - 0.3) / 0.4));
  const pos = i + t * t * (3 - 2 * t);
  return at.map((_, j) => Math.max(0, 1 - Math.abs(pos - j)));
}

export const whatToExpect: Scene = {
  name: 'expect',
  track: '[data-scene="expect"]',
  scrub: true,
  prepare(root) {
    root.classList.add('is-scrub');
    measure(root);
  },
  cleanup(root) {
    root.classList.remove('is-scrub');
    root.style.removeProperty('--h');
    stepsOf(root).forEach((item) => {
      item.style.removeProperty('--w');
    });
    lines.delete(root);
  },
  start: (root) => {
    const at = measure(root);
    return `top+=${String(Math.round(at[0] ?? 0))} ${String(LIT_LINE * 100)}%`;
  },
  end: (root) => {
    const at = linesOf(root);
    return `top+=${String(Math.round(at[at.length - 1] ?? 0))} ${String(LIT_LINE * 100)}%`;
  },
  build(tl, root) {
    const items = stepsOf(root);
    const position = { p: 0 };
    tl.to(
      position,
      {
        p: 1,
        duration: 1,
        onUpdate: () => {
          weightsAt(linesOf(root), position.p).forEach((weight, i) => {
            items[i]?.style.setProperty('--w', weight.toFixed(3));
          });
        },
      },
      0,
    );
  },
};
