const MAX_MESSAGE = 120;
const KEY_SHAPE = /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9_]*/g;
const EMAIL_SHAPE = /[^\s@]+@[^\s@]+/g;
const LONG_RUN = /[0-9a-fA-F]{12,}|\d{6,}/g;

export function describeFailure(error: unknown): {
  name: string;
  message: string;
} {
  const name = error instanceof Error ? error.name : 'NonError';
  const raw = error instanceof Error ? error.message : '';
  const message = raw
    .replace(/\s+/g, ' ')
    .replace(KEY_SHAPE, '[redacted]')
    .replace(EMAIL_SHAPE, '[redacted]')
    .replace(LONG_RUN, '[redacted]')
    .slice(0, MAX_MESSAGE);
  return { name, message };
}
