import {
  test as base,
  expect as baseExpect,
  type Locator,
} from '@playwright/test';

function coverOf(element: Element): string | undefined {
  const box = element.getBoundingClientRect();
  const inset = 1;
  const points = [
    [box.left + inset, box.top + inset],
    [box.right - inset, box.top + inset],
    [box.left + inset, box.bottom - inset],
    [box.right - inset, box.bottom - inset],
    [box.left + box.width / 2, box.top + box.height / 2],
  ] as const;
  for (const [x, y] of points) {
    const hit = document.elementFromPoint(x, y);
    if (hit === null) return `nothing at ${String(x)},${String(y)}`;
    if (hit === element || element.contains(hit) || hit.contains(element)) {
      continue;
    }
    const id = hit.id === '' ? '' : `#${hit.id}`;
    const classes = [...hit.classList].map((name) => `.${name}`).join('');
    return `<${hit.tagName.toLowerCase()}${id}${classes}> at ${String(x)},${String(y)}`;
  }
  return undefined;
}

export const test = base.extend<{ blockExternal: undefined }>({
  baseURL: async ({ baseURL }, use) => {
    await use(baseURL ?? `http://localhost:${process.env.PREVIEW_PORT ?? ''}`);
  },
  blockExternal: [
    async ({ context }, use) => {
      const blocked: string[] = [];
      await context.route(
        (url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
        (route) => {
          blocked.push(route.request().url());
          return route.abort('blockedbyclient');
        },
      );
      await use(undefined);
      expect(blocked, 'external requests were attempted').toEqual([]);
    },
    { auto: true },
  ],
});

export const expect = baseExpect.extend({
  async toBeFullyVisible(locator: Locator) {
    await baseExpect(locator).toBeInViewport({ ratio: 1 });
    const cover = await locator.evaluate(coverOf);
    return {
      name: 'toBeFullyVisible',
      pass: cover === undefined,
      message: () =>
        cover === undefined
          ? 'expected the element to be covered, but nothing covers it'
          : `the element is covered by ${cover}`,
    };
  },
});
