import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { buildCopy, removeCopy, type SiteCopy } from './support/build-copy';

let closed: SiteCopy | undefined;
let open: SiteCopy | undefined;

beforeAll(() => {
  closed = buildCopy({ env: { OFFLINE: 'true', SALES_OPEN: 'false' } });
  open = buildCopy({ env: { OFFLINE: 'true' } });
}, 600_000);

afterAll(() => {
  if (closed) removeCopy(closed);
  if (open) removeCopy(open);
});

function page(copy: SiteCopy | undefined): string {
  if (!copy) throw new Error('the site copy was not built');
  return copy.read('index.html');
}

const BUY_ANCHOR = /<a\b[^>]*data-testid="buy-link(-ticket)?"/g;

describe('the front page with SALES_OPEN=false', () => {
  test('no link to Stripe and no buy anchor', () => {
    const html = page(closed);
    expect(html).not.toContain('buy.stripe.com');
    expect(html.match(BUY_ANCHOR)).toBeNull();
    expect(html).not.toContain('data-testid="terms-note');
  });

  test('a visible status reads On sale soon in the hero and the ticket', () => {
    const html = page(closed);
    expect(html).toMatch(/data-testid="sale-status"[^>]*>\s*On sale soon\s*</);
    expect(html).toMatch(
      /data-testid="sale-status-ticket"[^>]*>\s*On sale soon\s*</,
    );
  });

  test('the early bird price still shows', () => {
    expect(page(closed)).toContain('$50');
  });

  test('a default build still has the buy link', () => {
    const html = page(open);
    expect(html.match(BUY_ANCHOR)?.length).toBe(2);
    expect(html).not.toContain('On sale soon');
  });
});
