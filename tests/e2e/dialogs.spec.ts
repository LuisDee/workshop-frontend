import { readFileSync } from 'node:fs';
import { POLICY_LINKS } from '../../src/lib/policy-links';
import { test, expect } from './fixtures';

interface PolicyFile {
  documents: {
    id: string;
    title: string;
    lead?: string;
    entries: { heading: string; text: string }[];
  }[];
}
const { documents } = JSON.parse(
  readFileSync('src/content/policies.json', 'utf8'),
) as PolicyFile;

for (const link of POLICY_LINKS) {
  const doc = documents.find((candidate) => candidate.id === link.id);
  if (doc === undefined) throw new Error(`no policy text for ${link.id}`);

  test.describe(`the ${link.label} pop-up`, () => {
    const open = async (page: import('@playwright/test').Page) => {
      await page.goto('/');
      await page.waitForFunction(() => window.__motion !== undefined);
      const opener = page
        .getByRole('contentinfo')
        .getByRole('link', { name: link.label });
      await opener.click();
      const dialog = page.getByRole('dialog', { name: doc.title });
      await expect(dialog).toBeVisible();
      return { opener, dialog };
    };

    test('opens over the page with the text from the policies file, and stays on the page', async ({
      page,
    }) => {
      const { dialog } = await open(page);
      await expect(page).toHaveURL(/\/$/);
      for (const entry of doc.entries) {
        await expect(dialog).toContainText(entry.heading);
        await expect(dialog).toContainText(entry.text.slice(0, 40));
      }
    });

    test('closes on the close button and gives focus back to the link', async ({
      page,
    }) => {
      const { opener, dialog } = await open(page);
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
    });

    test('closes on Escape and gives focus back to the link', async ({
      page,
    }) => {
      const { opener, dialog } = await open(page);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
    });

    test('closes on a press outside the glass and gives focus back to the link', async ({
      page,
    }) => {
      const { opener, dialog } = await open(page);
      await page.mouse.click(2, 2);
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();
    });

    test('a press that starts in the glass and ends outside keeps it open', async ({
      page,
    }) => {
      const { dialog } = await open(page);
      await dialog.getByRole('heading', { name: doc.title }).hover();
      await page.mouse.down();
      await page.mouse.move(2, 2);
      await page.mouse.up();
      await expect(dialog).toBeVisible();
    });

    test('a press inside the glass keeps it open', async ({ page }) => {
      const { dialog } = await open(page);
      await dialog.getByRole('heading', { name: doc.title }).click();
      await expect(dialog).toBeVisible();
    });
  });
}

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  for (const link of POLICY_LINKS) {
    test(`the ${link.label} link reaches its text`, async ({ page }) => {
      await page.goto('/');
      await page
        .getByRole('contentinfo')
        .getByRole('link', { name: link.label })
        .click();
      await expect(page).toHaveURL(new RegExp(`${link.href}$`));
      await expect(page.getByRole('main')).toContainText(
        documents.find((d) => d.id === link.id)?.entries[0]?.text ?? '',
      );
    });
  }
});

test('the pop-up is a native dialog and the page cannot scroll behind it', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => window.__motion !== undefined);
  await page
    .getByRole('contentinfo')
    .getByRole('link', { name: 'Terms' })
    .click();
  const state = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLDialogElement>('#m-terms');
    return {
      modal: dialog?.matches(':modal') ?? false,
      overflow: getComputedStyle(document.documentElement).overflow,
    };
  });
  expect(state.modal).toBe(true);
  expect(state.overflow).toBe('hidden');
});
