import { spawn, type ChildProcess } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { buildCopy, removeCopy, type SiteCopy } from './support/build-copy';

let copy: SiteCopy;
let preview: ChildProcess;
let origin: string;

function start(dir: string): Promise<{ child: ChildProcess; origin: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'npm',
      ['run', 'preview', '--', '--port', '0', '--ignore-lock'],
      {
        cwd: dir,
        env: {
          PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
          HOME: homedir(),
        },
      },
    );
    let seen = '';
    child.stdout.on('data', (chunk: Buffer) => {
      seen += chunk.toString();
      const found = /http:\/\/localhost:(\d+)/.exec(seen);
      if (found) {
        resolve({ child, origin: `http://localhost:${found[1] ?? ''}` });
      }
    });
    child.on('exit', () => {
      reject(new Error(`preview exited\n${seen}`));
    });
  });
}

beforeAll(async () => {
  copy = buildCopy({});
  const started = await start(copy.dir);
  preview = started.child;
  origin = started.origin;
}, 600_000);

afterAll(() => {
  preview.kill();
  removeCopy(copy);
});

const htmlFiles = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => path.join(entry.parentPath, entry.name));

describe('a plain request to the door list on the built site', () => {
  test('gets 404 with the ordinary 404 page and the three headers', async () => {
    const response = await fetch(`${origin}/admin/door-list`);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe(copy.read('404.html'));
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  });

  test('gets the same answer with a made-up token', async () => {
    const response = await fetch(`${origin}/admin/door-list`, {
      headers: { 'Cf-Access-Jwt-Assertion': 'a.b.c' },
    });
    expect(response.status).toBe(404);
    expect(await response.text()).toBe(copy.read('404.html'));
  });

  test('gets the same status and headers as any other path under /admin', async () => {
    const list = await fetch(`${origin}/admin/door-list`);
    const other = await fetch(`${origin}/admin/zzz`);
    expect(other.status).toBe(list.status);
    for (const name of ['cache-control', 'x-robots-tag', 'referrer-policy']) {
      expect(other.headers.get(name)).toBe(list.headers.get(name));
    }
  });

  test('gets 404 for a POST too', async () => {
    const response = await fetch(`${origin}/admin/door-list`, {
      method: 'POST',
    });
    expect(response.status).toBe(404);
  });
});

describe('nothing points to the door list', () => {
  test('robots.txt and the sitemap do not mention /admin', () => {
    expect(copy.read('robots.txt')).not.toContain('/admin');
    for (const file of readdirSync(copy.assets).filter((name) =>
      /^sitemap.*\.xml$/.test(name),
    )) {
      expect(copy.read(file)).not.toContain('admin');
    }
  });

  test('no built page links to it', () => {
    const linking = htmlFiles(copy.assets).filter((file) =>
      readFileSync(file, 'utf8').includes('/admin'),
    );
    expect(linking).toEqual([]);
  });
});
