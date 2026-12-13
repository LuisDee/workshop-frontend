/**
 * Holds every request of a page for `ms` before it goes out. This is network
 * latency for an engine that has no throttling switch, not a wait on the page.
 * @param {import('@playwright/test').Page} page
 * @param {number} ms
 */
export async function holdRequests(page, ms) {
  await page.route('**/*', async (route) => {
    await new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
    await route.continue();
  });
}
