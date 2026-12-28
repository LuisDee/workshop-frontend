import { fc } from '@fast-check/vitest';
import {
  execFileSync,
  spawnSync,
  type SpawnSyncReturns,
} from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { GATES, NIGHTLY_GATES, matrixJson } from '../../scripts/gates.mjs';
import {
  MAX_SHARDS,
  PROJECT_SECONDS_PER_TEST,
  VITEST_SECONDS_PER_FILE,
  RUNS_PER_SHARD,
  parseShard,
  playwrightProjectCounts,
  playwrightTestCount,
  shardCount,
  shardFromEnv,
  shardOfFiles,
  shardWeights,
  vitestShardSeconds,
  allTestFiles,
  vitestConfigArgs,
} from '../../scripts/lib/flake.mjs';

const root = path.resolve('.');
const nodeBin = path.dirname(process.execPath);

describe('shardCount', () => {
  test.each([
    [0, 1],
    [1, 1],
    [RUNS_PER_SHARD, 1],
    [RUNS_PER_SHARD + 1, 2],
    [12_000, 4],
    [RUNS_PER_SHARD * MAX_SHARDS, MAX_SHARDS],
    [RUNS_PER_SHARD * MAX_SHARDS + 1, MAX_SHARDS],
    [RUNS_PER_SHARD * (MAX_SHARDS - 1) + 1, MAX_SHARDS],
    [Number.MAX_SAFE_INTEGER, MAX_SHARDS],
  ])('%i runs need %i shards', (runs, shards) => {
    expect(shardCount(runs)).toBe(shards);
  });
});

describe('the sized matrix', () => {
  const entries = (shards: Record<string, number>) =>
    (
      JSON.parse(matrixJson(GATES, shards)) as {
        include: { name: string; shard?: string }[];
      }
    ).include;

  test('expands only the flake gate into 1/n to n/n', () => {
    const include = entries({ flake: 3 });
    expect(
      include.filter((gate) => gate.name === 'flake').map((g) => g.shard),
    ).toEqual(['1/3', '2/3', '3/3']);
    const others = include.filter((gate) => gate.name !== 'flake');
    expect(others).toEqual(
      GATES.filter((gate) => gate.name !== 'flake').map((gate) => ({
        ...gate,
      })),
    );
    expect(others.some((gate) => 'shard' in gate)).toBe(false);
  });

  test('puts weights on the flake entries only', () => {
    const { include } = JSON.parse(
      matrixJson(GATES, { flake: 3 }, { flake: '1:2:3' }),
    ) as { include: { name: string; weights?: string }[] };
    expect(
      include.filter((gate) => gate.name === 'flake').map((g) => g.weights),
    ).toEqual(['1:2:3', '1:2:3', '1:2:3']);
    expect(
      include
        .filter((gate) => gate.name !== 'flake')
        .some((gate) => 'weights' in gate),
    ).toBe(false);
  });

  test('keeps one entry with no shard key when the count is 1', () => {
    expect(entries({ flake: 1 })).toEqual(GATES.map((gate) => ({ ...gate })));
    expect(entries({})).toEqual(GATES.map((gate) => ({ ...gate })));
  });

  test('the nightly matrix is the plain nightly gates in a repository with no test files, beside the mutation shards', () => {
    const dir = repoWithBase();
    const { include } = JSON.parse(nightlyMatrix(dir)) as {
      include: { name: string }[];
    };
    const plain = (gates: readonly { name: string }[]) =>
      gates.filter((gate) => gate.name !== 'mutation-changed');
    expect(plain(include)).toEqual(plain(NIGHTLY_GATES));
    expect(include.map((gate) => gate.name)).toContain('mutation-changed');
  }, 30_000);

  test('the nightly matrix sizes flake from every test file, not from a diff', () => {
    const dir = repoWithBase();
    mkdirSync(path.join(dir, 'tests', 'unit'), { recursive: true });
    for (let at = 0; at < 12; at += 1) {
      writeFileSync(
        path.join(dir, 'tests', 'unit', `a${String(at)}.test.ts`),
        '',
      );
    }
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'tests');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const { include } = JSON.parse(nightlyMatrix(dir)) as {
      include: { name: string; shard?: string }[];
    };
    expect(
      include.filter((gate) => gate.name === 'flake').map((g) => g.shard),
    ).toEqual(['1/3', '2/3', '3/3']);
  }, 30_000);

  test('the nightly matrix still cuts the shards by count when the weights cannot be computed', () => {
    const dir = repoWithBase();
    writeFileSync(
      path.join(dir, 'playwright.config.ts'),
      "import { defineConfig } from '@playwright/test';\nexport default defineConfig({ testDir: 'tests/e2e' });\n",
    );
    mkdirSync(path.join(dir, 'tests', 'e2e'), { recursive: true });
    writeFileSync(
      path.join(dir, 'tests', 'e2e', 'only-skipped.spec.ts'),
      "import { test } from '@playwright/test';\ntest.skip('skipped', () => {});\n",
    );
    mkdirSync(path.join(dir, 'tests', 'unit'), { recursive: true });
    for (let at = 0; at < 12; at += 1) {
      writeFileSync(
        path.join(dir, 'tests', 'unit', `a${String(at)}.test.ts`),
        '',
      );
    }
    symlinkSync(
      path.join(root, 'node_modules'),
      path.join(dir, 'node_modules'),
    );
    git(dir, 'add', 'playwright.config.ts', 'tests');
    git(dir, 'commit', '-q', '-m', 'tests');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const { include } = JSON.parse(nightlyMatrix(dir)) as {
      include: { name: string; shard?: string; weights?: string }[];
    };
    const flake = include.filter((gate) => gate.name === 'flake');
    expect(flake.map((gate) => gate.shard)).toEqual(['1/3', '2/3', '3/3']);
    expect(flake.map((gate) => gate.weights)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  }, 60_000);
});

describe('the project cost table', () => {
  test('names exactly the projects in the Playwright config', async () => {
    const { default: config } = await import('../../playwright.config');
    const names = (config.projects ?? []).map((project) => project.name);
    expect(Object.keys(PROJECT_SECONDS_PER_TEST).sort()).toEqual(
      [...names].sort(),
    );
  });

  test('prices only test files that exist', () => {
    const files = new Set(allTestFiles());
    expect(
      Object.keys(VITEST_SECONDS_PER_FILE).filter((file) => !files.has(file)),
    ).toEqual([]);
  });
});

describe('the config a vitest file runs under', () => {
  test('includes every vitest file the nightly check lists', async () => {
    const { default: unit } = await import('../../vitest.config');
    const { default: email } = await import('../../vitest.email.config');
    const includes: Record<string, string[]> = {
      '': unit.test?.include ?? [],
      '--config vitest.email.config.ts': email.test?.include ?? [],
    };
    const files = allTestFiles().filter((file) => file.endsWith('.test.ts'));
    expect(files).toContain('tests/email/catcher.test.ts');
    const left = files.filter((file) => {
      const globs = includes[vitestConfigArgs(file).join(' ')] ?? [];
      return !globs.some((glob) => path.matchesGlob(file, glob));
    });
    expect(left).toEqual([]);
  });
});

describe('parseShard', () => {
  test('reads i/n', () => {
    expect(parseShard('2/3')).toEqual({ index: 2, total: 3 });
    expect(shardFromEnv('')).toBeNull();
    expect(shardFromEnv(undefined)).toBeNull();
  });

  test.each(['0/3', '4/3', '1', '1/0', 'a/b', '1/3/5', ' 1/3', '-1/3'])(
    'rejects %s',
    (text) => {
      expect(() => parseShard(text)).toThrow(/shard must look like/);
    },
  );
});

describe('shardOfFiles', () => {
  test('puts every file in exactly one shard', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string({ minLength: 1 }), { maxLength: 40 }),
        fc.integer({ min: 1, max: MAX_SHARDS }),
        (files, total) => {
          const landed = Array.from({ length: total }, (_, at) =>
            shardOfFiles(files, { index: at + 1, total }),
          ).flat();
          expect([...landed].sort()).toEqual([...files].sort());
        },
      ),
    );
  });
});

const modelledCosts = (
  counts: { name: string; tests: number }[],
  sizes: number[],
) => {
  const prices = counts.flatMap(({ name, tests }) =>
    Array.from(
      { length: tests },
      () => (PROJECT_SECONDS_PER_TEST as Record<string, number>)[name] ?? 0,
    ),
  );
  let at = 0;
  return sizes.map((size) => {
    const cost = prices.slice(at, at + size).reduce((a, b) => a + b, 0);
    at += size;
    return cost;
  });
};

describe('shardWeights', () => {
  const realCounts = [
    'offline-desktop',
    'firefox-desktop',
    'phone-iphone-17e',
    'phone-iphone-17e-in-app',
    'phone-iphone-17',
    'phone-iphone-17-in-app',
    'phone-iphone-17-pro-max',
    'phone-iphone-17-pro-max-in-app',
    'phone-galaxy-s24',
  ]
    .map((name) => ({ name, tests: 323 * 20 }))
    .concat([{ name: 'filmstrip', tests: 40 }]);

  test('covers every test and gives every shard a roughly equal modelled cost', () => {
    const total = realCounts.reduce((sum, project) => sum + project.tests, 0);
    const sizes = shardWeights(realCounts, MAX_SHARDS);
    expect(sizes).toHaveLength(MAX_SHARDS);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(total);
    const costs = modelledCosts(realCounts, sizes);
    const mean = costs.reduce((a, b) => a + b, 0) / costs.length;
    expect(Math.max(...costs)).toBeLessThanOrEqual(mean * 1.1);
  });

  test('counts the vitest files in each shard so that Playwright plus vitest is level', () => {
    const total = realCounts.reduce((sum, project) => sum + project.tests, 0);
    const offsets = vitestShardSeconds(allTestFiles(), MAX_SHARDS);
    expect(Math.max(...offsets)).toBeGreaterThan(0);
    const sizes = shardWeights(realCounts, MAX_SHARDS, offsets);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(total);
    const modelled = modelledCosts(realCounts, sizes).map(
      (cost, at) => cost + (offsets[at] ?? 0),
    );
    const mean = modelled.reduce((a, b) => a + b, 0) / modelled.length;
    expect(Math.max(...modelled)).toBeLessThanOrEqual(mean * 1.1);
    expect(Math.min(...modelled)).toBeGreaterThanOrEqual(mean * 0.9);
  });

  test('zero offsets give the sizes of no offsets', () => {
    const zeros = Array.from({ length: MAX_SHARDS }, () => 0);
    expect(shardWeights(realCounts, MAX_SHARDS, zeros)).toEqual(
      shardWeights(realCounts, MAX_SHARDS),
    );
  });

  test('offsets above the target still cover every test, none empty', () => {
    const total = realCounts.reduce((sum, project) => sum + project.tests, 0);
    const offsets = Array.from({ length: MAX_SHARDS }, (_, at) =>
      at < 3 ? 1_000_000 : 0,
    );
    const sizes = shardWeights(realCounts, MAX_SHARDS, offsets);
    expect(sizes).toHaveLength(MAX_SHARDS);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(total);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(1);
  });

  test('sizes sum to the test count and no shard is empty', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            name: fc.constantFrom(
              ...Object.keys(PROJECT_SECONDS_PER_TEST),
              'unknown-project',
            ),
            tests: fc.integer({ min: 0, max: 5000 }),
          }),
          { maxLength: 12 },
        ),
        fc.integer({ min: 1, max: MAX_SHARDS }),
        (counts, total) => {
          const tests = counts.reduce((sum, project) => sum + project.tests, 0);
          const sizes = shardWeights(counts, total);
          expect(sizes).toHaveLength(total);
          expect(sizes.reduce((a, b) => a + b, 0)).toBe(tests);
          expect(
            tests >= total ? Math.min(...sizes) : 1,
          ).toBeGreaterThanOrEqual(1);
        },
      ),
    );
  });
});

describe('the per-project count', () => {
  test('leaves out tests that Playwright skips statically, as its shard cut does', () => {
    const specs = [
      'tests/e2e/placeholder.spec.ts',
      'tests/sandbox/sandbox.spec.ts',
    ];
    const counts = playwrightProjectCounts(specs);
    expect(counts.find((project) => project.name === 'sandbox')?.tests).toBe(0);
    const active = counts.reduce((sum, project) => sum + project.tests, 0);
    expect(active).toBe(playwrightTestCount(specs, true));
    expect(playwrightTestCount(specs)).toBeGreaterThan(active);
  }, 60_000);
});

describe('Playwright shard weights', () => {
  const specs = ['tests/e2e/placeholder.spec.ts', 'tests/e2e/offline.spec.ts'];
  const list = (env: Record<string, string>, ...extra: string[]) => {
    const result = spawnSync(
      'npx',
      ['playwright', 'test', '--list', '--reporter=json', ...extra, ...specs],
      {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        env: envFor({ CI: '1', ...env }),
      },
    );
    expect(result.stderr).not.toMatch(/Error/);
    expect(result.status).toBe(0);
    const collect = (suite: unknown): string[] => {
      const node = suite as {
        specs?: {
          file: string;
          line: number;
          tests: { projectName: string }[];
        }[];
        suites?: unknown[];
      };
      return [
        ...(node.specs ?? []).flatMap((spec) =>
          spec.tests.map(
            (test) => `${test.projectName} ${spec.file}:${String(spec.line)}`,
          ),
        ),
        ...(node.suites ?? []).flatMap(collect),
      ];
    };
    return (JSON.parse(result.stdout) as { suites: unknown[] }).suites.flatMap(
      collect,
    );
  };

  test('shards hold exactly the sizes asked for and cover every test once', () => {
    const everything = list({});
    expect(everything.length).toBeGreaterThan(6);
    const sizes = [1, 2, everything.length - 3];
    const shards = [1, 2, 3].map((k) =>
      list({ PWTEST_SHARD_WEIGHTS: sizes.join(':') }, `--shard=${String(k)}/3`),
    );
    expect(shards.map((shard) => shard.length)).toEqual(sizes);
    expect(shards.flat().sort()).toEqual([...everything].sort());
  }, 120_000);
});

function nightlyMatrix(dir: string) {
  return execFileSync(
    process.execPath,
    [path.join(root, 'scripts', 'gates.mjs'), 'nightly-matrix'],
    { cwd: dir, encoding: 'utf8', env: envFor() },
  );
}

function envFor(env: Record<string, string> = {}) {
  return {
    PATH: `${nodeBin}:/usr/bin:/bin`,
    HOME: homedir(),
    GATES_BASE: 'origin/main',
    GATES_FULL: '0',
    ...env,
  };
}

function git(cwd: string, ...args: string[]) {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    stdio: 'pipe',
  });
}

function repoWithBase() {
  const dir = mkdtempSync(path.join(tmpdir(), 'flake-'));
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(dir, 'README.md'), 'base\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'topic');
  return dir;
}

function repoWithFlakyLastRepeat() {
  const dir = repoWithBase();
  writeFileSync(
    path.join(dir, 'playwright.config.ts'),
    "import { defineConfig } from '@playwright/test';\nexport default defineConfig({ testDir: 'tests', fullyParallel: true, retries: 0 });\n",
  );
  mkdirSync(path.join(dir, 'tests', 'e2e'), { recursive: true });
  writeFileSync(
    path.join(dir, 'tests', 'e2e', 'flaky.spec.ts'),
    "import { test } from '@playwright/test';\ntest('fails on the last repeat only', ({}, testInfo) => {\n  if (testInfo.repeatEachIndex === 19) throw new Error('flaky');\n});\n",
  );
  symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  git(dir, 'add', 'playwright.config.ts', 'tests');
  git(dir, 'commit', '-q', '-m', 'add flaky spec');
  return dir;
}

describe('a test that fails only on its 20th repeat', () => {
  const dir = repoWithFlakyLastRepeat();
  const runs = new Map<string, SpawnSyncReturns<string>>();
  const gate = (shard?: string) => {
    const key = shard ?? '';
    const known = runs.get(key);
    if (known !== undefined) return known;
    const result = runGate(shard);
    runs.set(key, result);
    return result;
  };
  const runGate = (shard?: string) =>
    spawnSync(
      process.execPath,
      [path.join(root, 'scripts', 'test-flake.mjs')],
      {
        cwd: dir,
        encoding: 'utf8',
        env: envFor(shard === undefined ? {} : { GATE_SHARD: shard }),
      },
    );

  test('fails the unsharded gate', () => {
    const result = gate();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('test:flake RED');
  }, 120_000);

  test('fails exactly the last shard and passes the others', () => {
    const statuses = ['1/3', '2/3', '3/3'].map((shard) => ({
      shard,
      status: gate(shard).status,
    }));
    expect(statuses).toEqual([
      { shard: '1/3', status: 0 },
      { shard: '2/3', status: 0 },
      { shard: '3/3', status: 1 },
    ]);
  }, 240_000);

  test('names the shard in the red line', () => {
    expect(gate('3/3').stderr).toContain('test:flake RED [shard 3/3]');
  }, 120_000);

  test.each([
    ['zeros', '0:0:0', '1/3'],
    ['the wrong count', '5:5', '1/3'],
    ['a non-integer', '1:x:2', '2/3'],
  ])(
    'rejects GATE_WEIGHTS of %s with exit 2',
    (_, weights, shard) => {
      const result = spawnSync(
        process.execPath,
        [path.join(root, 'scripts', 'test-flake.mjs')],
        {
          cwd: dir,
          encoding: 'utf8',
          env: envFor({ GATE_SHARD: shard, GATE_WEIGHTS: weights }),
        },
      );
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('GATE_WEIGHTS must be');
    },
    60_000,
  );

  test('cuts by equal count and says so when no weights are given', () => {
    expect(gate('1/3').stdout).toContain('equal test count');
  }, 120_000);

  test('rejects a malformed shard before running anything', () => {
    const result = gate('4/3');
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('shard must look like');
  }, 60_000);
});

describe('which project lands in which shard', () => {
  test('shard 1 holds all of the first project when its weight is that project', () => {
    const dir = repoWithBase();
    writeFileSync(
      path.join(dir, 'playwright.config.ts'),
      "import { defineConfig } from '@playwright/test';\nexport default defineConfig({ fullyParallel: true, retries: 0, projects: [{ name: 'alpha', testDir: 'tests/a' }, { name: 'beta', testDir: 'tests/b' }] });\n",
    );
    for (const [folder, count] of [
      ['a', 3],
      ['b', 4],
    ] as const) {
      mkdirSync(path.join(dir, 'tests', folder), { recursive: true });
      writeFileSync(
        path.join(dir, 'tests', folder, 'x.spec.ts'),
        `import { test } from '@playwright/test';\n${Array.from({ length: count }, (_, at) => `test('t${String(at)}', () => {});`).join('\n')}\n`,
      );
    }
    symlinkSync(
      path.join(root, 'node_modules'),
      path.join(dir, 'node_modules'),
    );
    const projectsIn = (shard: string) => {
      const result = spawnSync(
        'npx',
        ['playwright', 'test', '--list', '--reporter=json', `--shard=${shard}`],
        {
          cwd: dir,
          encoding: 'utf8',
          env: envFor({ PWTEST_SHARD_WEIGHTS: '3:2:2' }),
        },
      );
      expect(result.status).toBe(0);
      const names: string[] = [];
      const walk = (suite: unknown) => {
        const node = suite as {
          specs?: { tests: { projectName: string }[] }[];
          suites?: unknown[];
        };
        for (const spec of node.specs ?? []) {
          for (const test of spec.tests) names.push(test.projectName);
        }
        for (const child of node.suites ?? []) walk(child);
      };
      for (const suite of (JSON.parse(result.stdout) as { suites: unknown[] })
        .suites) {
        walk(suite);
      }
      return names;
    };
    expect(projectsIn('1/3')).toEqual(['alpha', 'alpha', 'alpha']);
    expect(projectsIn('2/3')).toEqual(['beta', 'beta']);
    expect(projectsIn('3/3')).toEqual(['beta', 'beta']);
  }, 120_000);
});
