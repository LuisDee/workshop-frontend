/** @type {import('../../lib/fault-registry.mjs').GateFault} */
const fault = {
  name: 'title overflows sideways on a 360 wide Chromium phone',
  file: 'src/layouts/Layout.astro',
  edit: {
    from: '<style is:global>',
    to: '<style is:global>\n      @media (max-width: 500px) {\n        main > h1 {\n          min-width: 600px;\n        }\n      }',
  },
  command: 'test:e2e -- --project=phone-galaxy-s24',
};

export default fault;
