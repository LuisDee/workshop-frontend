export default {
  name: 'typecheck',
  script: 'typecheck',
  reads: [
    'src/**',
    'tests/**',
    'lab/**',
    'formal/**',
    'media/**',
    '.claude/skills/**',
  ],
};
