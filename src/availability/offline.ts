import type { Workshop } from '../lib/content-schema';
import { sync } from '../stripe/apply';
import { desiredFrom } from '../stripe/desired';
import { FakeStripe } from '../stripe/fake';
import type { LinkReader } from './types';

export async function offlineReader(
  workshop: Workshop,
  now = new Date(),
): Promise<LinkReader> {
  const fake = new FakeStripe();
  const desired = desiredFrom(workshop, 'http://localhost', now);
  await sync(fake, desired);
  return fake;
}
