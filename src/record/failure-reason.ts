import { scrubKeys } from '../env/guard';

const MAX_MESSAGE = 120;
const SCRUBBED_KEY = /\b(?:[a-z]{2}_(?:live|test)|whsec)_\.\.\.[A-Za-z0-9]*/g;
const EMAIL_SHAPE = /[^\s@]+@[^\s@]+/g;
const LONG_RUN = /[0-9a-fA-F]{12,}|\d{6,}/g;

export function describeFailure(error: unknown): {
  name: string;
  message: string;
} {
  const name = error instanceof Error ? error.name : 'NonError';
  const raw = error instanceof Error ? scrubKeys(error.message) : '';
  const message = raw
    .replace(/\s+/g, ' ')
    .replace(SCRUBBED_KEY, '[redacted]')
    .replace(EMAIL_SHAPE, '[redacted]')
    .replace(LONG_RUN, '[redacted]')
    .slice(0, MAX_MESSAGE);
  return { name, message };
}
