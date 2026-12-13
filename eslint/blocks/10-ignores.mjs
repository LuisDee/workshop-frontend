import { globalIgnores } from 'eslint/config';

export default globalIgnores([
  'dist/',
  '.astro/',
  '.cloudflare/',
  '.wrangler/',
  'node_modules/',
  '.stryker-tmp/',
]);
