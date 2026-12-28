/** @type {import('../../lib/fault-registry.mjs').MutationFault} */
const fault = {
  kind: 'mutation',
  name: 'your-time tests lose their assertions',
  changes: [
    {
      file: 'tests/unit/your-time.test.ts',
      content:
        "import { test } from 'vitest';\n\ntest('asserts nothing', () => {});\n",
    },
  ],
  expect: 'src/lib/your-time.ts',
  healthy: 'src/lib/when.ts',
};

export default fault;
