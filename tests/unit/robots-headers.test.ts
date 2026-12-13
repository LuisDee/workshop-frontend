import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Block {
  pattern: string;
  headers: Map<string, string>;
}

function parseHeadersFile(text: string): Block[] {
  const blocks: Block[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      blocks.push({ pattern: line.trim(), headers: new Map() });
      continue;
    }
    const block = blocks.at(-1);
    const colon = line.indexOf(':');
    if (block === undefined || colon < 0) continue;
    block.headers.set(
      line.slice(0, colon).trim().toLowerCase(),
      line.slice(colon + 1).trim(),
    );
  }
  return blocks;
}

const blocks = parseHeadersFile(readFileSync('public/_headers', 'utf8'));
const robotsBlocks = blocks.filter((block) =>
  block.headers.has('x-robots-tag'),
);

describe('public/_headers', () => {
  it('sends X-Robots-Tag noindex only on the workers.dev preview hosts', () => {
    expect(robotsBlocks).toHaveLength(1);
    const [block] = robotsBlocks;
    expect(block?.pattern).toMatch(/^https:\/\/[^/]*\.workers\.dev\/\*$/);
    expect(block?.headers.get('x-robots-tag')).toMatch(/noindex/);
  });

  it('sends no X-Robots-Tag to every path on the production host', () => {
    const everything = blocks.filter((block) =>
      ['/*', '*'].includes(block.pattern),
    );
    expect(everything.length).toBeGreaterThan(0);
    for (const block of everything) {
      expect(block.headers.has('x-robots-tag')).toBe(false);
    }
  });

  it('still sends the security headers to every path', () => {
    const everything = blocks.find((block) => block.pattern === '/*');
    expect(everything?.headers.has('content-security-policy')).toBe(true);
  });
});
