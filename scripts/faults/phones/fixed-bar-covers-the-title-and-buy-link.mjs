/** @type {import('../../lib/fault-registry.mjs').GateFault} */
const fault = {
  name: 'fixed bar covers the title and buy link',
  file: 'src/layouts/Layout.astro',
  edit: {
    from: '<main id="main" tabindex="-1">',
    to: '<main id="main" tabindex="-1">\n      <div style="position:fixed;top:0;left:0;right:0;height:100vh;z-index:9"></div>',
  },
  command: 'test:e2e',
  shards: 5,
};

export default fault;
