import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runAttendees,
  type AttendeesDeps,
  type AttendeesWorkshop,
} from '../../../src/record/attendees-cli';
import { SELECT_SQL } from '../../../src/record/d1-ledger';
import type { RecordReader } from '../../../src/record/reader';
import { SCOPE, type TestDatabase } from './record';

export const WORKSHOP: AttendeesWorkshop = {
  slug: 'test-workshop',
  label: SCOPE.workshop,
};

export const FULL_ENV = {
  CLOUDFLARE_API_TOKEN: 'token-for-tests-only',
  CLOUDFLARE_ACCOUNT_ID: 'account-for-tests',
  ATTENDEES_DATABASE_ID: 'database-for-tests',
};

export function readerOver(database: TestDatabase): RecordReader {
  return {
    async selectRows() {
      const { results } = await database.db.prepare(SELECT_SQL).all();
      return results;
    },
  };
}

export interface Written {
  readonly data: string;
  readonly mode: number;
}

export interface Outcome {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly files: Map<string, Written>;
}

export function scratch(): {
  repoRoot: string;
  homeDir: string;
  outside: string;
} {
  const base = mkdtempSync(path.join(os.tmpdir(), 'attendees-'));
  return {
    repoRoot: path.join(base, 'repo'),
    homeDir: path.join(base, 'home'),
    outside: path.join(base, 'outside'),
  };
}

export async function run(
  argv: readonly string[],
  options: {
    reader: RecordReader;
    env?: Record<string, string | undefined>;
    workshops?: readonly AttendeesWorkshop[];
    repoRoot?: string;
    homeDir?: string;
    createReader?: AttendeesDeps['createReader'];
  },
): Promise<Outcome> {
  const out: string[] = [];
  const err: string[] = [];
  const files = new Map<string, Written>();
  const code = await runAttendees({
    argv,
    env: options.env ?? FULL_ENV,
    workshops: options.workshops ?? [WORKSHOP],
    createReader: options.createReader ?? (() => options.reader),
    out: (text) => out.push(text),
    err: (text) => err.push(text),
    writeFile: (file, data, mode) => files.set(file, { data, mode }),
    repoRoot: options.repoRoot ?? '/nonexistent/repo',
    homeDir: options.homeDir ?? '/nonexistent/home',
    now: () => new Date(Date.UTC(2026, 11, 19, 12, 0, 0)),
  });
  return { code, out: out.join('\n'), err: err.join('\n'), files };
}
