import { createServer } from 'node:net';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { fanout, limiter, runSolo } from '../../scripts/lib/fanout.mjs';
import { acquireSlot, parsePorts } from '../../scripts/lib/slots.mjs';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('fanout', () => {
  test('in CI it returns the number the script runs today', () => {
    vi.stubEnv('CI', '1');
    vi.stubEnv('HEAVY_FANOUT', '1');
    expect(fanout(4)).toBe(4);
    expect(fanout(Infinity)).toBe(Infinity);
  });

  test('locally it defaults to two', () => {
    vi.stubEnv('CI', '');
    vi.stubEnv('HEAVY_FANOUT', '');
    expect(fanout(4)).toBe(2);
    expect(fanout(Infinity)).toBe(2);
  });

  test('HEAVY_FANOUT sets it locally', () => {
    vi.stubEnv('CI', '');
    vi.stubEnv('HEAVY_FANOUT', '1');
    expect(fanout(4)).toBe(1);
  });

  test.each(['0', '-1', 'abc', '1.5', '1e3', '0x10', ' 3 '])(
    'a bad value %s falls back to two',
    (bad) => {
      vi.stubEnv('CI', '');
      vi.stubEnv('HEAVY_FANOUT', bad);
      expect(fanout(4)).toBe(2);
    },
  );
});

describe('limiter', () => {
  function tracked(limit: number, count: number) {
    const run = limiter(limit);
    const opens: (() => void)[] = [];
    let live = 0;
    let peak = 0;
    const results = Array.from({ length: count }, (_, value) =>
      run(async () => {
        live += 1;
        peak = Math.max(peak, live);
        await new Promise<void>((resolve) => opens.push(resolve));
        live -= 1;
        return value;
      }),
    );
    return { results, opens, peak: () => peak };
  }

  test('never runs more than n at once, runs all, keeps input order', async () => {
    const { results, opens, peak } = tracked(2, 5);
    let finished = 0;
    while (finished < 5) {
      await vi.waitFor(() => {
        expect(opens.length).toBeGreaterThan(finished);
      });
      opens[finished]?.();
      finished += 1;
    }
    expect(await Promise.all(results)).toEqual([0, 1, 2, 3, 4]);
    expect(peak()).toBe(2);
  });

  test('an Infinity limit runs everything at once', async () => {
    const { results, opens, peak } = tracked(Infinity, 4);
    await vi.waitFor(() => {
      expect(opens).toHaveLength(4);
    });
    opens.forEach((open) => {
      open();
    });
    await Promise.all(results);
    expect(peak()).toBe(4);
  });

  test('after a batch drains, the next batch gets the full limit again', async () => {
    const run = limiter(2);
    await Promise.all([
      run(() => Promise.resolve(1)),
      run(() => Promise.resolve(2)),
    ]);
    const { results, opens, peak } = (() => {
      let live = 0;
      let peakLive = 0;
      const gates: (() => void)[] = [];
      const started = Array.from({ length: 2 }, () =>
        run(async () => {
          live += 1;
          peakLive = Math.max(peakLive, live);
          await new Promise<void>((resolve) => gates.push(resolve));
          live -= 1;
        }),
      );
      return { results: started, opens: gates, peak: () => peakLive };
    })();
    await vi.waitFor(() => {
      expect(opens).toHaveLength(2);
    });
    opens.forEach((open) => {
      open();
    });
    await Promise.all(results);
    expect(peak()).toBe(2);
  });

  test('a rejecting task rejects and later tasks still run', async () => {
    const run = limiter(1);
    const failing = run(() => Promise.reject(new Error('boom')));
    const after = run(() => Promise.resolve('ok'));
    await expect(failing).rejects.toThrow('boom');
    await expect(after).resolves.toBe('ok');
  });
});

describe('default slots', () => {
  test('a local run gets one slot, so a second run waits for it', async () => {
    expect(parsePorts(undefined)).toHaveLength(1);
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const address = probe.address();
    const free = typeof address === 'object' && address ? address.port : 0;
    await new Promise((resolve) => probe.close(resolve));

    const first = await acquireSlot({ ports: [free] });
    let second = false;
    let told = false;
    const waiting = acquireSlot({
      ports: [free],
      pollMs: 20,
      onWait: () => {
        told = true;
      },
    }).then((slot) => {
      second = true;
      return slot;
    });
    await vi.waitFor(() => {
      expect(told).toBe(true);
    });
    expect(second).toBe(false);
    await first.release();
    const slot = await waiting;
    expect(second).toBe(true);
    await slot.release();
  });
});

describe('runSolo', () => {
  test('a solo task runs with nothing else running, and the rest share the limit', async () => {
    let live = 0;
    let peak = 0;
    const overlap: string[] = [];
    const task = async (name: string) => {
      live += 1;
      peak = Math.max(peak, live);
      if (name === 'solo' && live > 1) overlap.push(name);
      for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
      if (name === 'solo' && live > 1) overlap.push(name);
      live -= 1;
      return name;
    };
    const names = ['a', 'solo', 'b', 'c'];
    const results = await runSolo(
      names,
      (name) => name === 'solo',
      limiter(2),
      task,
    );
    expect(results).toEqual(names);
    expect(overlap).toEqual([]);
    expect(peak).toBe(2);
  });
});
