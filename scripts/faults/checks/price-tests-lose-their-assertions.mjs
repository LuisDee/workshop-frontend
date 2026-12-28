/** @type {import('../../lib/fault-registry.mjs').MutationFault} */
const fault = {
  kind: 'mutation',
  name: 'price tests lose their assertions',
  changes: [
    {
      file: 'tests/unit/price.test.ts',
      edit: {
        from: `    expect(formatPrice(minorUnits, code)).toBe(
      expectedPrice(minorUnits, symbol, decimals),
    );
`,
        to: '    void [minorUnits, code, symbol, decimals];\n',
      },
    },
    {
      file: 'tests/unit/price-at.test.ts',
      content:
        "import { test } from 'vitest';\n\ntest('asserts nothing', () => {});\n",
    },
    {
      file: 'tests/unit/build-link-price.test.ts',
      content:
        "import { test } from 'vitest';\n\ntest('asserts nothing', () => {});\n",
    },
  ],
  expect: 'src/lib/price.ts',
  healthy: 'src/lib/when.ts',
};

export default fault;
