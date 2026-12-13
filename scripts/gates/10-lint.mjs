export default {
  name: 'lint',
  script: 'lint',
  reads: [
    'src/**/*.{ts,tsx,js,mjs,cjs,astro}',
    'src/content/workshops/*',
    'tests/**',
    'lab/**',
    'formal/**',
    '.claude/skills/**',
  ],
};
