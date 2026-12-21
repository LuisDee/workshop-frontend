import type { Scene } from '../registry';

export const LIT_LINE = 0.4;
const ROW_SPREAD = 0.03;
const HOLD_START = 0.3;
const HOLD_SLACK = 0.015;
const SAME_ROW_PX = 1;

const lines = new WeakMap<HTMLElement, number[]>();

function stepsOf(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-step]')];
}

function rowOffset(centres: readonly number[], index: number): number {
  const y = centres[index] ?? 0;
  const row = centres.flatMap((other, j) =>
    Math.abs(other - y) <= SAME_ROW_PX ? [j] : [],
  );
  return row.indexOf(index) - (row.length - 1) / 2;
}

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
  const at = centres.map((y, i) => y + rowOffset(centres, i) * spread);
  lines.set(root, at);
  root.dataset.litAt = at.map((y) => y.toFixed(1)).join(' ');
  return at;
}

function linesOf(root: HTMLElement): number[] {
  return lines.get(root) ?? measure(root);
}

export function weightsAt(
  at: readonly number[],
  progress: number,
  slack = Infinity,
): number[] {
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
  const hold = Math.min(HOLD_START, slack / Math.abs(to - from));
  const t = Math.max(0, Math.min(1, (f - i - hold) / (1 - 2 * hold)));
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
    delete root.dataset.litAt;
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
          weightsAt(
            linesOf(root),
            position.p,
            HOLD_SLACK * window.innerHeight,
          ).forEach((weight, i) => {
            items[i]?.style.setProperty('--w', weight.toFixed(3));
          });
        },
      },
      0,
    );
  },
};
