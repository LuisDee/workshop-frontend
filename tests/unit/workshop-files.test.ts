import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { loadWorkshops } from '../../src/lib/workshop-files';

const source = path.resolve(
  'src/content/workshops/beginner-heels-workshop.json',
);
const base = JSON.parse(readFileSync(source, 'utf8')) as Record<
  string,
  unknown
>;

const folders: string[] = [];
function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'workshop-files-'));
  folders.push(dir);
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const file = (overrides: Record<string, unknown>) =>
  JSON.stringify({ ...base, ...overrides });

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true });
});

describe('loading the workshop files', () => {
  test('returns every workshop in file name order and skips other files', () => {
    const dir = folder({
      'b.json': file({ slug: 'second', stripeLookupKey: 'second-key' }),
      'a.json': file({ slug: 'first', stripeLookupKey: 'first-key' }),
      'notes.txt': 'not json at all',
    });
    expect(loadWorkshops(dir).map((w) => w.slug)).toEqual(['first', 'second']);
  });

  test('names the file whose content is not a valid workshop', () => {
    const dir = folder({ 'bad.json': file({ title: '' }) });
    expect(() => loadWorkshops(dir)).toThrow(/^bad\.json: /);
  });

  test('refuses two files that share a slug', () => {
    const dir = folder({
      'a.json': file({ stripeLookupKey: 'one' }),
      'b.json': file({ stripeLookupKey: 'two' }),
    });
    expect(() => loadWorkshops(dir)).toThrow(/slug/);
  });

  test('returns nothing for an empty folder', () => {
    expect(loadWorkshops(folder({}))).toEqual([]);
  });
});
