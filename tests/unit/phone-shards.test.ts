import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  checkGateFault,
  loadPhoneFaults,
} from '../../scripts/lib/fault-registry.mjs';
import { shardOfFiles } from '../../scripts/lib/flake.mjs';
import { phoneUnits } from '../../scripts/lib/phone-units.mjs';

const root = path.resolve('.');
const faults = await loadPhoneFaults();
const units = phoneUnits(faults);
const sharded = faults.filter((fault) => fault.shards !== undefined);

describe('the phone check units', () => {
  test('every shard of a sharded fault runs once and no command is lost', () => {
    expect(sharded.length).toBeGreaterThan(0);
    for (const fault of sharded) {
      const total = fault.shards ?? 0;
      const commands = units
        .filter((unit) => unit.name.startsWith(`${fault.name} (shard `))
        .map((unit) => unit.command);
      expect(commands).toEqual(
        Array.from(
          { length: total },
          (_, at) =>
            `${fault.command} -- --shard=${String(at + 1)}/${String(total)}`,
        ),
      );
    }
    for (const fault of faults.filter((entry) => entry.shards === undefined)) {
      expect(units.map((unit) => unit.command)).toContain(fault.command);
    }
  });

  test('every unit has its own name', () => {
    expect(new Set(units.map((unit) => unit.name)).size).toBe(units.length);
  });

  test('each job shard takes a different unit and together they take all', () => {
    const taken = Array.from({ length: units.length }, (_, at) =>
      shardOfFiles(units, { index: at + 1, total: units.length }),
    );
    expect(taken.every((chosen) => chosen.length === 1)).toBe(true);
    expect(taken.flat()).toEqual(units);
  });
});

describe('the pull request matrix', () => {
  test('gives check-the-phones one job per unit, numbered 1/N to N/N', () => {
    const { include } = JSON.parse(
      execFileSync(process.execPath, ['scripts/gates.mjs', 'matrix'], {
        cwd: root,
        encoding: 'utf8',
      }),
    ) as { include: { name: string; shard?: string }[] };
    const jobs = include.filter((gate) => gate.name === 'check-the-phones');
    expect(jobs.map((job) => job.shard)).toEqual(
      units.map((_, at) => `${String(at + 1)}/${String(units.length)}`),
    );
  });
});

describe('a fault with a bad shard count', () => {
  const base = {
    name: 'x',
    command: 'test:e2e',
    file: 'a.txt',
    content: 'b',
  };

  test.each([1, 2.5, 0, -3, '5'])('rejects shards: %s', (shards) => {
    expect(() => {
      checkGateFault({ ...base, shards });
    }).toThrow(/shards/);
  });

  test('accepts 2', () => {
    expect(() => {
      checkGateFault({ ...base, shards: 2 });
    }).not.toThrow();
  });
});
