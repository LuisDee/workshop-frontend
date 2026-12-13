import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));
const env = loadEnv('development', root, '');

// Only `npm run test:contract:sandbox` uses this file. The default `vitest run`
// reads vitest.config.ts, so CI and `npm run verify` never need a Stripe key.
export default defineConfig({
  test: {
    include: ['tests/contract/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    provide: { stripeSecretKey: env.STRIPE_SECRET_KEY ?? '' },
  },
});
