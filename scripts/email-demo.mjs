import { randomBytes } from 'node:crypto';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { findMailpit, startMailpit } from './lib/mailpit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const once = process.argv.includes('--once');

/** @type {string} */
let bin;
try {
  bin = findMailpit();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
});
/** @type {Awaited<ReturnType<typeof startMailpit>> | undefined} */
let mailpit;
/** @type {{ dispose: () => Promise<void> } | undefined} */
let stack;
let failed = false;
try {
  /** @type {typeof import('../tests/email/support/stack')} */
  const support = await server.ssrLoadModule('/tests/email/support/stack.ts');
  mailpit = await startMailpit({ bin, httpPort: 8025, smtpPort: 1025 });
  const signingSecret = `whsec_${randomBytes(16).toString('hex')}`;
  const built = await support.buildStack({
    mailpitUrl: mailpit.url,
    signingSecret,
    organisers: support.ORGANISERS.join(','),
  });
  stack = built;

  const sessionId = `cs_test_demo_${randomBytes(4).toString('hex')}`;
  const response = await built.deliver(
    support.bookingEvent({
      sessionId,
      name: 'Demo Dancer',
      email: 'demo.dancer@example.com',
    }),
  );
  if (response.status !== 200) {
    throw new Error(`the webhook answered ${String(response.status)}`);
  }
  const listed = await fetch(`${mailpit.url}/api/v1/messages`);
  /** @type {unknown} */
  const body = await listed.json();
  const { messages } =
    /** @type {{ messages: { Subject: string; To: { Address: string }[] }[] }} */ (
      body
    );
  if (messages.length === 0) {
    throw new Error(
      `no email arrived. The webhook log said: ${JSON.stringify(built.logs.slice(-3))}`,
    );
  }
  for (const message of messages) {
    console.log(`Subject: ${message.Subject}`);
    console.log(`To:      ${message.To.map((to) => to.Address).join(', ')}`);
  }
  console.log(`Inbox:   ${mailpit.url}`);
  console.log(
    'A made-up booking went through the real webhook handler, a local D1 and the catcher: the confirmation to the buyer and the notice to two made-up organisers. Nothing left this machine.',
  );
  if (!once) {
    console.log('Mailpit stays up. Press Ctrl-C to stop.');
    await new Promise((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
  }
} catch (error) {
  failed = true;
  console.error(
    `email:demo failed: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  await stack?.dispose();
  await mailpit?.stop();
  await server.close();
}
process.exit(failed ? 1 : 0);
