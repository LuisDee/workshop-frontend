/** @type {import('../../lib/fault-registry.mjs').RuleFault} */
const fault = {
  kind: 'rule',
  name: 'images: raw img outside ContentImage',
  file: 'src/pages/seeded-raw-img.astro',
  content: '---\n---\n\n<img src="/x.jpg" alt="x" />\n',
  rules: ['no-restricted-syntax'],
  says: 'ContentImage',
};

export default fault;
