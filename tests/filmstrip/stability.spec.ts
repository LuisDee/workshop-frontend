import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { test, expect } from '../e2e/fixtures';
import { filmstrip } from '../../scripts/filmstrip.mjs';

test('two filmstrip runs give byte-identical contact sheets', async ({
  baseURL,
}) => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'filmstrip-'));
  try {
    const first = await filmstrip({
      outDir: path.join(base, 'a'),
      origin: baseURL ?? '',
    });
    const second = await filmstrip({
      outDir: path.join(base, 'b'),
      origin: baseURL ?? '',
    });
    expect(first.length).toBeGreaterThanOrEqual(2);
    expect(second.map((file) => path.basename(file))).toEqual(
      first.map((file) => path.basename(file)),
    );
    for (const [index, file] of first.entries()) {
      const a = await readFile(file);
      const b = await readFile(second[index] ?? '');
      expect(a.length).toBeGreaterThan(1000);
      expect(b.equals(a), `${path.basename(file)} differs between runs`).toBe(
        true,
      );
    }
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('contact sheets do not depend on how fast availability answers', async ({
  baseURL,
}) => {
  const upstream = new URL(baseURL ?? '');
  let delayMs = 0;
  const proxy = http.createServer((req, res) => {
    const forward = () => {
      const u = http.request(
        {
          host: upstream.hostname,
          port: upstream.port,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (answer) => {
          res.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(res);
        },
      );
      u.on('error', () => {
        res.destroy();
      });
      res.on('close', () => {
        u.destroy();
      });
      req.pipe(u);
    };
    if ((req.url ?? '').includes('/availability/') && delayMs > 0) {
      // eslint-disable-next-line no-restricted-syntax -- the delay is the injected fault, not a wait on the page
      setTimeout(forward, delayMs);
    } else {
      forward();
    }
  });
  await new Promise<void>((resolve) => {
    proxy.listen(0, '127.0.0.1', resolve);
  });
  const origin = `http://127.0.0.1:${String((proxy.address() as AddressInfo).port)}`;
  const base = await mkdtemp(path.join(os.tmpdir(), 'filmstrip-'));
  try {
    delayMs = 0;
    const first = await filmstrip({ outDir: path.join(base, 'a'), origin });
    delayMs = 600;
    const second = await filmstrip({ outDir: path.join(base, 'b'), origin });
    expect(first.length).toBeGreaterThanOrEqual(2);
    expect(second.map((file) => path.basename(file))).toEqual(
      first.map((file) => path.basename(file)),
    );
    for (const [index, file] of first.entries()) {
      const a = await readFile(file);
      const b = await readFile(second[index] ?? '');
      expect(a.length).toBeGreaterThan(1000);
      expect(b.equals(a), `${path.basename(file)} differs between runs`).toBe(
        true,
      );
    }
  } finally {
    await new Promise<void>((resolve) => {
      proxy.close(() => {
        resolve();
      });
      proxy.closeAllConnections();
    });
    await rm(base, { recursive: true, force: true });
  }
});
