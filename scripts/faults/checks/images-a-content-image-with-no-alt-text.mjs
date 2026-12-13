/** @type {import('../../lib/fault-registry.mjs').SyncFault} */
const fault = {
  kind: 'sync',
  name: 'images: a content image with no alt text',
  file: 'src/content/images/seeded-no-alt.json',
  content: '{ "src": "./placeholder-studio.jpg" }\n',
  says: 'alt: write a description, or set decorative: true',
};

export default fault;
