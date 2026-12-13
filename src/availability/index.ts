import type { Workshop } from '../lib/content-schema';
import { offlineReader } from './offline';
import { createRealReader } from './real';
import type { LinkReader } from './types';

export type { Failure, LinkReader, Places } from './types';

export interface ReaderSource {
  readonly offline: boolean;
  readonly key: string | undefined;
  readonly workshop: Workshop;
}

export async function createLinkReader({
  offline,
  key,
  workshop,
}: ReaderSource): Promise<LinkReader | undefined> {
  if (offline) return offlineReader(workshop);
  return key === undefined || key === '' ? undefined : createRealReader(key);
}
