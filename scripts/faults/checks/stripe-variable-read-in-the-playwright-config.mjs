/** @type {import('../../lib/fault-registry.mjs').LintFault} */
const fault = {
  kind: 'lint',
  name: 'stripe variable read in the playwright config',
  file: 'playwright.config.ts',
  append: true,
  content: '\nexport const seededKey = process.env.STRIPE_SECRET_KEY;\n',
  rules: ['no-restricted-syntax'],
};

export default fault;
