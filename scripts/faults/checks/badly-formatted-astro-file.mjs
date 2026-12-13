/** @type {import('../../lib/fault-registry.mjs').FormatFault} */
const fault = {
  kind: 'format',
  name: 'badly formatted astro file',
  file: 'src/pages/seeded-bad-format.astro',
  content: '---\n---\n<div    class="a"   >   <p>x</p></div>\n',
};

export default fault;
