/** @type {import('../../lib/fault-registry.mjs').MutationFault} */
const fault = {
  kind: 'mutation',
  name: 'schema tests lose their assertions',
  changes: [
    {
      file: 'tests/unit/content-schema.test.ts',
      content:
        "import { test } from 'vitest';\n\ntest('asserts nothing', () => {});\n",
    },
  ],
  expect: 'src/lib/content-schema.ts',
  healthy: 'src/lib/when.ts',
};

export default fault;
