import net from 'node:net';
import process from 'node:process';

export const DEFAULT_PORTS = [47311, 47312];
export const DEFAULT_POLL_MS = 500;
const HOST = '127.0.0.1';
const PEEK_TIMEOUT_MS = 1000;

/**
 * @typedef {{ pid: number, script: string, cwd: string }} Holder
 * @typedef {{ release: () => Promise<void>, port: number }} Slot
 * @typedef {{
 *   ports?: number[],
 *   pollMs?: number,
 *   onWait?: (holder: Partial<Holder>) => void,
 *   info?: Holder,
 * }} AcquireOptions
 */

/**
 * Read the slot ports from a comma list such as the HEAVY_SLOT_PORTS variable.
 * @param {string | undefined} text
 * @returns {number[]}
 */
export function parsePorts(text) {
  if (!text) return DEFAULT_PORTS;
  const ports = text.split(',').map((part) => Number(part.trim()));
  if (
    ports.some((port) => !Number.isInteger(port) || port < 1 || port > 65535)
  ) {
    throw new Error(
      `HEAVY_SLOT_PORTS must be a comma list of ports, got "${text}"`,
    );
  }
  return ports;
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function pause(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * @param {number} port
 * @param {Holder} info
 * @returns {Promise<net.Server | null>} null when another process holds the port
 */
function tryListen(port, info) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      socket.on('error', () => {
        socket.destroy();
      });
      socket.end(`${JSON.stringify(info)}\n`);
    });
    server.once('error', (error) => {
      if ('code' in error && error.code === 'EADDRINUSE') resolve(null);
      else reject(error);
    });
    server.listen({ port, host: HOST, exclusive: true }, () => {
      resolve(server);
    });
  });
}

/**
 * Ask whoever holds the port who they are.
 * @param {number} port
 * @returns {Promise<Partial<Holder>>}
 */
function peek(port) {
  return new Promise((resolve) => {
    let text = '';
    const socket = net.connect({ port, host: HOST });
    const finish = () => {
      socket.destroy();
      try {
        const holder = /** @type {unknown} */ (
          JSON.parse(text.split('\n')[0] ?? '')
        );
        resolve(/** @type {Partial<Holder>} */ (holder));
      } catch {
        resolve({});
      }
    };
    socket.setTimeout(PEEK_TIMEOUT_MS, finish);
    socket.on('data', (chunk) => {
      text += chunk.toString();
    });
    socket.on('end', finish);
    socket.on('error', finish);
  });
}

/**
 * Take one of the machine-wide slots. Each slot is a loopback port: the kernel
 * frees it when its holder dies, so a killed run never leaves a stale slot.
 * @param {AcquireOptions} [options]
 * @returns {Promise<Slot>}
 */
export async function acquireSlot(options = {}) {
  const ports = options.ports ?? DEFAULT_PORTS;
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const info = options.info ?? {
    pid: process.pid,
    script: 'unknown',
    cwd: process.cwd(),
  };
  let told = false;
  for (;;) {
    for (const port of ports) {
      const server = await tryListen(port, info);
      if (server) {
        /** @type {Set<import('node:net').Socket>} */
        const sockets = new Set();
        server.on('connection', (socket) => {
          sockets.add(socket);
          socket.on('close', () => sockets.delete(socket));
        });
        return {
          port,
          release: () =>
            new Promise((resolve) => {
              for (const socket of sockets) socket.destroy();
              server.close(() => {
                resolve();
              });
            }),
        };
      }
    }
    if (!told) {
      told = true;
      const first = ports[0];
      options.onWait?.(first === undefined ? {} : await peek(first));
    }
    await pause(pollMs);
  }
}
