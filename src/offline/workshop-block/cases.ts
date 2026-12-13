import {
  knownPlaces,
  unknownPlaces,
  type Places,
} from '../../lib/availability';
import type { Workshop } from '../../lib/content-schema';

export const DAY = 86_400_000;
const FEW = 3;

export interface Case {
  status: Workshop['status'];
  places: (capacity: number) => Places;
  daysFromStart: number;
}

export const cases: Record<string, Case> = {
  open: {
    status: 'on-sale',
    places: (capacity) => knownPlaces(capacity, 0),
    daysFromStart: -30,
  },
  'few-left': {
    status: 'on-sale',
    places: (capacity) => knownPlaces(capacity, capacity - FEW),
    daysFromStart: -30,
  },
  'sold-out': {
    status: 'on-sale',
    places: (capacity) => knownPlaces(capacity, capacity),
    daysFromStart: -30,
  },
  unknown: {
    status: 'on-sale',
    places: () => unknownPlaces,
    daysFromStart: -30,
  },
  draft: { status: 'draft', places: () => unknownPlaces, daysFromStart: -30 },
  cancelled: {
    status: 'cancelled',
    places: () => unknownPlaces,
    daysFromStart: -30,
  },
  closed: { status: 'past', places: () => unknownPlaces, daysFromStart: 1 },
};
