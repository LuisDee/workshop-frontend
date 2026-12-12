// Prefix and body stay in separate literals so secret scanners find no whole key.
export function fakeKey(prefix: string, body: string): string {
  return prefix + body;
}
