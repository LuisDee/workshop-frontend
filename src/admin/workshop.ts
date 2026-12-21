import { assertUniqueSlugs, workshopSchema } from '../lib/content-schema';
import { contentFiles } from '../record/content-files';
import type { DoorWorkshop } from './door-list';

export function doorWorkshop(): DoorWorkshop {
  const workshops = Object.values(contentFiles).map((file) =>
    workshopSchema.parse(file),
  );
  assertUniqueSlugs(workshops);
  const [only] = workshops;
  if (workshops.length !== 1 || only === undefined) {
    throw new Error(
      `expected one workshop in the content folder, found ${String(workshops.length)}`,
    );
  }
  return {
    label: only.stripeLookupKey,
    capacity: only.capacity,
    price: only.price,
    earlyBirdPrice: only.earlyBird?.price ?? null,
    currency: only.currency,
    zone: only.start.zone,
  };
}
