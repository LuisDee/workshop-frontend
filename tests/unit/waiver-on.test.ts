import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { workshopSchema } from '../../src/lib/content-schema';
import { observe } from '../../src/stripe/apply';
import { desiredFrom } from '../../src/stripe/desired';
import { driftOf } from '../../src/stripe/drift';
import { FakeStripe } from '../../src/stripe/fake';
import { plan } from '../../src/stripe/plan';
import { policiesSchema } from '../../src/lib/policies-schema';
import { SITE, stamped, sync } from './stripe-support';

const workshop = workshopSchema.parse(
  JSON.parse(
    readFileSync('src/content/workshops/beginner-heels-workshop.json', 'utf8'),
  ),
);
const BEFORE_DEADLINE = new Date('2026-12-21T12:00:00Z');
const want = desiredFrom(workshop, SITE, BEFORE_DEADLINE);

describe('the owner turned the liability waiver on (2026-12-21)', () => {
  it('asks Stripe for the terms tick box on both buy links', () => {
    expect(want.tiers.map((t) => t.tier)).toEqual(['early', 'standard']);
    expect(want.tiers.map((t) => t.link.termsRequired)).toEqual([true, true]);
  });

  it('says a link without the tick box will be replaced', async () => {
    const fake = new FakeStripe();
    const without = {
      ...want,
      tiers: want.tiers.map((t) => ({
        ...t,
        link: { ...t.link, termsRequired: false },
      })),
    };
    await sync(fake, await stamped(without, workshop));
    const observed = await observe(fake, want);
    const lines = driftOf(plan(want, observed), observed, want).map(
      (d) => `${d.field} file=${d.file} stripe=${d.stripe}`,
    );
    expect(lines.join('\n')).toMatch(
      /consent_collection\.terms_of_service \(link will be replaced\) file=required stripe=none/,
    );
  });

  it('leads the terms with the safety entry and keeps the document unapproved', () => {
    const policies = policiesSchema.parse(
      JSON.parse(readFileSync('src/content/policies.json', 'utf8')),
    );
    const terms = policies.documents.find((d) => d.id === 'terms');
    expect(terms?.entries[0]?.heading).toBe('Your safety and responsibility');
    expect(terms?.approved).toBe(false);
  });
});
