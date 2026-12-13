/** @type {import('../../lib/fault-registry.mjs').TypeFault} */
const fault = {
  kind: 'type',
  name: 'type error in astro file',
  file: 'src/pages/seeded-type-error.astro',
  content:
    "---\nconst count: number = 'not a number';\n---\n\n<p>{count}</p>\n",
  code: 'ts(2322)',
};

export default fault;
