import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const nodeBin = path.dirname(process.execPath);
const COPIED = [
  'package.json',
  'astro.config.mjs',
  'tsconfig.json',
  'cloudflare.config.ts',
  'src',
  'public',
];

export interface SiteCopy {
  dir: string;
  assets: string;
  read: (name: string) => string;
}

const OWN_CACHES = new Set(['.astro', '.vite']);

export function linkNodeModules(dir: string) {
  const modules = path.join(root, 'node_modules');
  mkdirSync(path.join(dir, 'node_modules'));
  for (const name of readdirSync(modules)) {
    if (OWN_CACHES.has(name)) continue;
    symlinkSync(path.join(modules, name), path.join(dir, 'node_modules', name));
  }
}

export function copySite(edit?: (dir: string) => void): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'build-copy-'));
  for (const name of COPIED) {
    cpSync(path.join(root, name), path.join(dir, name), { recursive: true });
  }
  linkNodeModules(dir);
  edit?.(dir);
  return dir;
}

export function buildCopy(options: {
  env?: Record<string, string>;
  edit?: (dir: string) => void;
}): SiteCopy {
  const dir = copySite(options.edit);
  const result = spawnSync('npm', ['run', 'build'], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: `${nodeBin}:/usr/bin:/bin`,
      HOME: homedir(),
      ...options.env,
    },
  });
  if (result.status !== 0) {
    throw new Error(`build failed\n${result.stdout}\n${result.stderr}`);
  }
  const assets = path.join(dir, '.cloudflare/output/v1/workers/default/assets');
  return {
    dir,
    assets,
    read: (name) => readFileSync(path.join(assets, name), 'utf8'),
  };
}

export function editJson(
  file: string,
  change: (value: Record<string, unknown>) => void,
) {
  const value = JSON.parse(readFileSync(file, 'utf8')) as Record<
    string,
    unknown
  >;
  change(value);
  writeFileSync(file, JSON.stringify(value));
}

export function removeCopy(copy: SiteCopy) {
  rmSync(copy.dir, { recursive: true, force: true });
}
