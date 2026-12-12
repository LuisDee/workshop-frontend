import { test as base, expect } from '@playwright/test';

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

export { expect };
