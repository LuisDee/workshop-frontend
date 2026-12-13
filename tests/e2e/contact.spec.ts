import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures';

interface Host {
  name: string;
  label: string;
  instagram: string;
}
interface Contact {
  email?: string;
  emailLabel: string;
  hosts: Host[];
}

const { contact } = JSON.parse(
  readFileSync('src/content/site.json', 'utf8'),
) as { contact: Contact };

function checkContact() {
  test('links the email and every host to the right place', async ({
    page,
  }) => {
    await page.goto('/');
    const region = page.getByRole('region', { name: contact.emailLabel });
    await expect(region).toBeVisible();
    await expect(
      region.getByRole('heading', { name: contact.emailLabel }),
    ).toBeVisible();
    await expect(region.getByRole('link')).toHaveCount(contact.hosts.length);
    const mailtos = await page
      .getByRole('link')
      .evaluateAll(
        (links) =>
          links.filter((link) =>
            link.getAttribute('href')?.startsWith('mailto:'),
          ).length,
      );
    expect(mailtos).toBe(0);
    for (const host of contact.hosts) {
      const link = region.getByRole('link', { name: host.label, exact: true });
      await expect(link).toHaveCount(1);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', host.instagram);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
    }
  });
}

test.describe('contact', () => {
  checkContact();

  test.describe('with JavaScript off', () => {
    test.use({ javaScriptEnabled: false });
    checkContact();
  });
});
