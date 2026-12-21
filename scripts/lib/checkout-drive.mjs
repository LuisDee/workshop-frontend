export const WAIT = 30_000;

export const CARD = {
  visa: { number: '4242424242424242', cvc: '123' },
  mastercard: { number: '5555555555554444', cvc: '123' },
  amex: { number: '378282246310005', cvc: '1234' },
  gb: { number: '4000008260000000', cvc: '123' },
  generic: { number: '4000000000000002', cvc: '123' },
  insufficient: { number: '4000000000009995', cvc: '123' },
  expired: { number: '4000000000000069', cvc: '123' },
  cvc: { number: '4000000000000127', cvc: '123' },
  processing: { number: '4000000000000119', cvc: '123' },
  threeds: { number: '4000002500003155', cvc: '123' },
};

/** @param {import('playwright').Page} page */
export async function pageText(page) {
  const parts = [];
  for (const frame of page.frames()) {
    parts.push(
      await frame
        .locator('body')
        .innerText({ timeout: 1000 })
        .catch(() => ''),
    );
  }
  return parts.join('\n');
}

/** @param {import('playwright').Page} page */
export async function snippet(page) {
  const text = await pageText(page).catch(() => '');
  return text.replace(/\s+/g, ' ').trim().slice(0, 240);
}

/**
 * @param {import('playwright').Page} page
 * @param {RegExp} pattern
 * @param {number} [timeout]
 */
export async function waitForText(page, pattern, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const lines = (await pageText(page))
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line) => line.length > 0 && line.length < 200);
    const hit = lines.find((line) => pattern.test(line));
    if (hit !== undefined) return hit;
    await page.waitForTimeout(500);
  }
  return undefined;
}

/** @param {import('playwright').Page} page */
export async function useUsd(page) {
  await page.waitForSelector('select[name=billingCountry]', {
    timeout: WAIT,
  });
  const toggle = page.getByText(/^\$\d+\.\d\d$/).first();
  if (
    await toggle
      .waitFor({ timeout: 3000 })
      .then(() => true)
      .catch(() => false)
  ) {
    await toggle.click().catch(() => undefined);
  }
  await page.selectOption('select[name=billingCountry]', 'US');
  await page.waitForTimeout(1500);
}

/**
 * @param {import('playwright').Page} page
 * @param {{ number: string; cvc: string }} card
 * @param {string} email
 */
export async function fillCard(page, card, email) {
  await page.waitForSelector('input[name=cardNumber]', { timeout: WAIT });
  await page.fill('input[name=email]', email);
  await page.fill('input[name=cardNumber]', card.number);
  await page.fill('input[name=cardExpiry]', '12 / 34');
  await page.fill('input[name=cardCvc]', card.cvc);
  await page.fill('input[name=billingName]', 'Test Buyer');
  const fullName = page.locator('#individualName');
  if ((await fullName.count()) > 0) await fullName.fill('Test Buyer');
  const postcode = page.locator('input[name=billingPostalCode]');
  if ((await postcode.count()) > 0) await postcode.fill('90210');
}

/** @param {import('playwright').Page} page */
export async function pressPay(page) {
  await page.locator('[data-testid="hosted-payment-submit-button"]').click();
}

/**
 * @param {import('playwright').Page} page
 * @param {string} email
 */
export async function fillBuyer(page, email) {
  await page.fill('input[name=email]', email);
  await page.fill('input[name=billingName]', 'Test Buyer');
  const fullName = page.locator('#individualName');
  if ((await fullName.count()) > 0) await fullName.fill('Test Buyer');
  const postcode = page.locator('input[name=billingPostalCode]');
  if ((await postcode.count()) > 0) await postcode.fill('90210');
}

/**
 * @param {import('playwright').Page} page
 * @param {string} part
 */
export async function waitForFrame(page, part) {
  const deadline = Date.now() + WAIT;
  while (Date.now() < deadline) {
    const frame = page.frames().find((f) => f.url().includes(part));
    if (frame !== undefined) return frame;
    await page.waitForTimeout(250);
  }
  throw new Error(`no frame on ${part}`);
}

/** @param {import('playwright').Page} page */
export async function findLinkButton(page) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      if (!frame.url().includes('express-checkout')) continue;
      const label = await frame
        .locator('[aria-label*="onelink" i], [title*="onelink" i]')
        .first()
        .getAttribute('aria-label', { timeout: 500 })
        .catch(() => null);
      if (label !== null) return label;
    }
    await page.waitForTimeout(500);
  }
  return undefined;
}
