export const WAIT = 30_000;

/** @type {Record<string, { number: string; outcome: 'paid' | 'unpaid' }>} */
export const CARDS = {
  success: { number: '4242424242424242', outcome: 'paid' },
  decline: { number: '4000000000000002', outcome: 'unpaid' },
  threeds: { number: '4000002500003155', outcome: 'paid' },
  'threeds-fail': { number: '4000002500003155', outcome: 'unpaid' },
};

/**
 * @param {import('playwright').Page} page
 * @param {string} card
 * @param {string} email
 */
export async function fillCheckout(page, card, email) {
  await page.waitForSelector('input[name=cardNumber]', { timeout: WAIT });
  await page.fill('input[name=email]', email);
  await page.fill('input[name=cardNumber]', CARDS[card].number);
  await page.fill('input[name=cardExpiry]', '12 / 34');
  await page.fill('input[name=cardCvc]', '123');
  await page.fill('input[name=billingName]', 'Test Buyer');
  const fullName = page.locator('#individualName');
  if ((await fullName.count()) > 0) await fullName.fill('Test Buyer');
  const postcode = page.locator('input[name=billingPostalCode]');
  if ((await postcode.count()) > 0) await postcode.fill('90210');
  await page.locator('[data-testid="hosted-payment-submit-button"]').click();
}

/**
 * @param {import('playwright').Page} page
 * @param {string} origin
 */
export async function expectThanks(page, origin) {
  await page.waitForURL(`${origin}/thanks/?session_id=*`, { timeout: WAIT });
  await page
    .getByRole('heading', { name: /thank you/i })
    .waitFor({ timeout: WAIT });
}

/**
 * @param {import('playwright').Page} page
 * @param {string} origin
 */
export function expectNoRedirect(page, origin) {
  if (page.url().startsWith(`${origin}/thanks/`)) {
    throw new Error('redirected to the thanks page, expected no redirect');
  }
}

/**
 * @param {import('playwright').Browser} browser
 * @param {string} linkUrl
 * @param {string} origin
 * @param {string} card
 * @param {string} email
 */
export async function driveBrowser(browser, linkUrl, origin, card, email) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(linkUrl, { timeout: WAIT });
    await fillCheckout(page, card, email);
    if (card === 'success') {
      await expectThanks(page, origin);
    } else if (card === 'decline') {
      await page
        .getByText(/declined/i)
        .first()
        .waitFor({ timeout: WAIT });
      expectNoRedirect(page, origin);
    } else {
      const frame = await waitForChallengeFrame(page);
      const button = card === 'threeds' ? 'COMPLETE' : 'FAIL';
      await clickUntilGone(frame, button);
      if (card === 'threeds') {
        await expectThanks(page, origin);
      } else {
        await page.waitForTimeout(3000);
        expectNoRedirect(page, origin);
      }
    }
  } finally {
    await context.close();
  }
}

/**
 * The test challenge ignores a click made before its page has settled, and it
 * gives no ready signal. Click again every two seconds until the frame is gone.
 * @param {import('playwright').Frame} frame
 * @param {string} name
 */
export async function clickUntilGone(frame, name) {
  const deadline = Date.now() + WAIT;
  while (Date.now() < deadline) {
    if (frame.isDetached()) return;
    await frame
      .getByRole('button', { name })
      .click({ timeout: 2000 })
      .catch(() => undefined);
    await frame.page().waitForTimeout(2000);
  }
  if (!frame.isDetached()) {
    throw new Error(`the ${name} button did not close the challenge`);
  }
}

/** @param {import('playwright').Page} page */
export async function waitForChallengeFrame(page) {
  const deadline = Date.now() + WAIT;
  while (Date.now() < deadline) {
    const frame = page
      .frames()
      .find((candidate) => candidate.url().includes('testmode-acs.stripe.com'));
    if (frame !== undefined) return frame;
    await page.waitForTimeout(250);
  }
  throw new Error('the 3-D Secure challenge frame did not appear');
}

/**
 * @param {import('stripe').default} stripe
 * @param {string} linkId
 * @param {string} email
 */
export async function findSession(stripe, linkId, email) {
  const deadline = Date.now() + WAIT;
  do {
    const { data } = await stripe.checkout.sessions.list({
      payment_link: linkId,
      limit: 100,
    });
    const found = data.find(
      (session) => session.customer_details?.email === email,
    );
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  } while (Date.now() < deadline);
  return undefined;
}
