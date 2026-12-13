/** The headers `public/_headers` gives every path, as [name, value] pairs. */
export function headersForAllPaths(file: string): [string, string][] {
  const block = file
    .split(/\n\s*\n/)
    .map((part) => part.trim().split('\n'))
    .find(([first]) => first?.trim() === '/*');
  return (block ?? []).slice(1).map((line) => {
    const colon = line.indexOf(':');
    return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
  });
}
