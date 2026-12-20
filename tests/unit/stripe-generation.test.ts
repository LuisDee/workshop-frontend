import { describe, expect, it } from 'vitest';
import { sync } from '../../src/stripe/apply';
import { desiredFrom } from '../../src/stripe/desired';
import { driftOf } from '../../src/stripe/drift';
import { FakeStripe } from '../../src/stripe/fake';
import { generationOf } from '../../src/stripe/generation';
import { observe } from '../../src/stripe/apply';
import { plan } from '../../src/stripe/plan';
import { renderDrift } from '../../src/stripe/render';
import { BEFORE, SITE, stamped, workshopWith } from './stripe-support';

describe('generationOf', () => {
  const base = workshopWith({});

  it('gives the same answer for the same file and site', async () => {
    expect(await generationOf(base, SITE)).toBe(await generationOf(base, SITE));
    expect(await generationOf(base, SITE)).toMatch(/^[0-9a-f]{32}$/);
  });

  it('ignores the order of keys at every depth', async () => {
    const reordered = {
      ...Object.fromEntries(Object.entries(base).reverse()),
      venue: Object.fromEntries(Object.entries(base.venue).reverse()),
    } as typeof base;
    expect(await generationOf(reordered, SITE)).toBe(
      await generationOf(base, SITE),
    );
  });

  it.each([
    ['price', { price: 7000 }],
    ['capacity', { capacity: 40 }],
    ['status', { status: 'cancelled' }],
    ['title', { title: 'Another title' }],
    [
      'deadline',
      {
        earlyBird: {
          price: 5000,
          deadline: { at: '2026-12-21T12:00:00', zone: 'America/Los_Angeles' },
        },
      },
    ],
  ])('changes when the %s changes', async (_name, change) => {
    expect(await generationOf(workshopWith(change), SITE)).not.toBe(
      await generationOf(base, SITE),
    );
  });

  it('changes when the site address changes', async () => {
    expect(await generationOf(base, 'https://other.example')).not.toBe(
      await generationOf(base, SITE),
    );
  });

  it('is the same for a site address with and without trailing slashes', async () => {
    expect(await generationOf(base, `${SITE}/`)).toBe(
      await generationOf(base, SITE),
    );
    expect(await generationOf(base, `${SITE}//`)).toBe(
      await generationOf(base, SITE),
    );
  });
});

describe('the stamp is the first write of a sync', () => {
  it('goes before every other change, when an old file is on the account', async () => {
    const fake = new FakeStripe();
    await sync(
      fake,
      await stamped(desiredFrom(workshopWith({}), SITE, BEFORE)),
    );
    const next = workshopWith({ price: 7000, capacity: 40 });
    const want = {
      ...desiredFrom(next, SITE, BEFORE),
      generation: await generationOf(next, SITE),
    };
    const actions = plan(want, await observe(fake, want));
    expect(actions[0]).toMatchObject({
      kind: 'updateProduct',
      generation: want.generation,
    });
    expect(actions.length).toBeGreaterThan(2);
    const mark = fake.calls.length;
    await sync(fake, want);
    const writes = fake.calls
      .slice(mark)
      .filter((c) => /^(create|update|set|deactivate)/.test(c));
    expect(writes[0]).toBe('updateProduct');
    expect([...fake.state.products.values()][0]?.generation).toBe(
      want.generation,
    );
  });

  it('is part of the product create on a fresh account', async () => {
    const fake = new FakeStripe();
    const w = workshopWith({});
    const want = {
      ...desiredFrom(w, SITE, BEFORE),
      generation: await generationOf(w, SITE),
    };
    const actions = plan(want, await observe(fake, want));
    expect(actions[0]).toMatchObject({
      kind: 'createProduct',
      generation: want.generation,
    });
  });

  it('plans nothing more once it is written', async () => {
    const fake = new FakeStripe();
    const want = await stamped(desiredFrom(workshopWith({}), SITE, BEFORE));
    await sync(fake, want);
    expect(plan(want, await observe(fake, want))).toEqual([]);
  });
});

describe('stripe:verify and the stamp', () => {
  it('names an account that was not synced from this file', async () => {
    const fake = new FakeStripe();
    const old = workshopWith({});
    await sync(fake, await stamped(desiredFrom(old, SITE, BEFORE), old));
    const next = workshopWith({ capacity: 40 });
    const want = {
      ...desiredFrom(next, SITE, BEFORE),
      generation: await generationOf(next, SITE),
    };
    const observed = await observe(fake, want);
    const lines = driftOf(plan(want, observed), observed, want).map(
      renderDrift,
    );
    expect(lines.join('\n')).toMatch(
      new RegExp(
        `product workshop-\\S+ generation \\(account not synced from this file\\) file=${want.generation} stripe=${observed.product?.generation ?? ''}`,
      ),
    );
  });
});
