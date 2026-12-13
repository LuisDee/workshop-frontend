import type { Workshop } from '../lib/content-schema';
import { apply, observe } from '../stripe/apply';
import { desiredFrom } from '../stripe/desired';
import { FakeStripe } from '../stripe/fake';
import { plan } from '../stripe/plan';
import type { LinkReader } from './types';

export async function offlineReader(workshop: Workshop): Promise<LinkReader> {
  const fake = new FakeStripe();
  const desired = desiredFrom(workshop, 'http://localhost', new Date());
  await apply(fake, plan(desired, await observe(fake, desired)));
  return fake;
}
