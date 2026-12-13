import {
  test as base,
  expect as baseExpect,
  type Locator,
} from '@playwright/test';

export function coverOf(element: Element): string | undefined {
  const box = element.getBoundingClientRect();
  const inset = 1;
  const points = [0, 0.5, 1].flatMap((across) =>
    [0, 0.5, 1].map(
      (down) =>
        [
          box.left + inset + across * (box.width - 2 * inset),
          box.top + inset + down * (box.height - 2 * inset),
        ] as const,
    ),
  );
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

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/** WebKit draws video controls from blob: images of the page's own origin. A blob URL is local when the origin inside it is. */
function isLocal(url: URL): boolean {
  if (url.protocol === 'blob:') {
    return URL.canParse(url.pathname) && isLocal(new URL(url.pathname));
  }
  return LOCAL_HOSTS.includes(url.hostname);
}

export const test = base.extend<{ blockExternal: string[] }>({
  baseURL: async ({ baseURL }, use) => {
    await use(baseURL ?? `http://localhost:${process.env.PREVIEW_PORT ?? ''}`);
  },
  blockExternal: [
    async ({ context }, use) => {
      const blocked: string[] = [];
      await context.route(
        (url) => !isLocal(url),
        (route) => {
          blocked.push(route.request().url());
          return route.abort('blockedbyclient');
        },
      );
      await use(blocked);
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
