import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['formal/availability/**/*.test.ts'],
    environment: 'node',
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
