import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const script = path.resolve('scripts/nightly-issue.mjs');
const RUN = 'https://github.com/o/r/actions/runs/1';

function fakeGh(issues: { number: number; title: string }[]) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-gh-'));
  const log = path.join(dir, 'calls.log');
  writeFileSync(path.join(dir, 'list.json'), JSON.stringify(issues));
  const bin = path.join(dir, 'gh');
  writeFileSync(
    bin,
    `#!/bin/sh
printf '%s\\n' "$*" >> "${log}"
if [ "$1 $2" = "issue list" ]; then cat "${dir}/list.json"; fi
`,
  );
  chmodSync(bin, 0o755);
  return { dir, log };
}

function run(
  fake: { dir: string; log: string },
  result: string,
  event = 'schedule',
  ref = 'refs/heads/main',
) {
  const done = spawnSync(process.execPath, [script, result, RUN, event, ref], {
    encoding: 'utf8',
    env: {
      PATH: `${fake.dir}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
    },
  });
  let calls: string[];
  try {
    calls = readFileSync(fake.log, 'utf8').split('\n').filter(Boolean);
  } catch {
    calls = [];
  }
  const writes = calls.filter((call) => !call.startsWith('issue list'));
  return { status: done.status, stdout: done.stdout, calls, writes };
}

const OPEN = [
  { number: 41, title: 'nightly red later' },
  { number: 42, title: 'nightly red' },
];

describe('the nightly issue', () => {
  test('red with no open issue creates one with the run link', () => {
    const out = run(fakeGh([OPEN[0] ?? { number: 0, title: '' }]), 'red');
    expect(out.status).toBe(0);
    expect(out.writes).toHaveLength(1);
    expect(out.writes[0]).toContain('issue create --title nightly red');
    expect(out.writes[0]).toContain(RUN);
  });

  test('red with an open issue comments on it and creates no second one', () => {
    const out = run(fakeGh(OPEN), 'red');
    expect(out.status).toBe(0);
    expect(out.writes).toHaveLength(1);
    expect(out.writes[0]).toContain('issue comment 42');
    expect(out.writes[0]).toContain(RUN);
  });

  test('green closes the open issue with a comment', () => {
    const out = run(fakeGh(OPEN), 'green');
    expect(out.status).toBe(0);
    expect(out.writes).toHaveLength(1);
    expect(out.writes[0]).toContain('issue close 42');
    expect(out.writes[0]).toContain('--comment');
  });

  test('green with no open issue does nothing', () => {
    const out = run(fakeGh([]), 'green');
    expect(out.status).toBe(0);
    expect(out.writes).toEqual([]);
  });

  test('a run that did not finish opens the issue and says so', () => {
    const out = run(fakeGh([]), 'cancelled');
    expect(out.status).toBe(0);
    expect(out.writes).toHaveLength(1);
    expect(out.writes[0]).toContain('issue create');
    expect(out.writes[0]).toContain(`did not finish: ${RUN}`);
  });

  test('a run that did not finish comments on the open issue and never closes it', () => {
    const out = run(fakeGh(OPEN), 'cancelled');
    expect(out.status).toBe(0);
    expect(out.writes).toHaveLength(1);
    expect(out.writes[0]).toContain('issue comment 42');
    expect(out.writes[0]).toContain(`Did not finish: ${RUN}`);
  });

  test('a dispatch from another branch writes nothing and says what it would do', () => {
    const out = run(fakeGh([]), 'red', 'workflow_dispatch', 'refs/heads/topic');
    expect(out.status).toBe(0);
    expect(out.writes).toEqual([]);
    expect(out.stdout).toContain('would create');
  });

  test('a dispatch on main writes like the schedule', () => {
    const out = run(fakeGh([]), 'red', 'workflow_dispatch', 'refs/heads/main');
    expect(out.writes).toHaveLength(1);
    expect(out.writes[0]).toContain('issue create');
  });

  test('an unknown result fails', () => {
    expect(run(fakeGh([]), 'maybe').status).toBe(1);
  });
});
