export const KINDS = ['script', 'availability', 'video'] as const;
export type ReportKind = (typeof KINDS)[number];

export const MESSAGE_LIMIT = 200;
const PATH_LIMIT = 200;

export interface ClientReport {
  readonly kind: ReportKind;
  readonly message: string;
  readonly path: string;
}

const isKind = (value: unknown): value is ReportKind =>
  KINDS.some((kind) => kind === value);

const cutAt = (text: string, marks: readonly string[]): string => {
  const at = marks
    .map((mark) => text.indexOf(mark))
    .filter((index) => index >= 0);
  return at.length === 0 ? text : text.slice(0, Math.min(...at));
};

/** Reads an untrusted body into a report, copying only the three allowed fields. */
export function parseReport(input: unknown): ClientReport | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return undefined;
  }
  const { kind, message, path } = input as Record<string, unknown>;
  if (!isKind(kind) || typeof message !== 'string') return undefined;
  if (typeof path !== 'string' || !path.startsWith('/')) return undefined;
  const text = cutAt(message, ['?']).trim().slice(0, MESSAGE_LIMIT);
  if (text === '') return undefined;
  return {
    kind,
    message: text,
    path: cutAt(path, ['?', '#']).slice(0, PATH_LIMIT),
  };
}
