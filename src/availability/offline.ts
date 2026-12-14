import type { Workshop } from '../lib/content-schema';
import { sync } from '../stripe/apply';
import { desiredFrom } from '../stripe/desired';
import { FakeStripe } from '../stripe/fake';
import type { LinkReader } from './types';

export async function offlineReader(workshop: Workshop): Promise<LinkReader> {
  const fake = new FakeStripe();
  const desired = desiredFrom(workshop, 'http://localhost', new Date());
  await sync(fake, desired);
  return fake;
}
