/** @type {import('../../lib/fault-registry.mjs').GateFault} */
const fault = {
  name: 'phone-iphone-17 switches from WebKit to Chromium',
  file: 'playwright.config.ts',
  edit: {
    from: "use: { ...device, browserName: 'webkit' as const },",
    to: "use: { ...device, browserName: 'chromium' as const },",
  },
  command: 'test:e2e -- --project=phone-iphone-17',
};

export default fault;
