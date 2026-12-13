import { randomBytes } from 'node:crypto';
import {
  mkdir,
  readFile,
  readdir,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

export const DEFAULT_PORTS = [47311];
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
 * @typedef {{ name: string, port: number, id: string }} Ticket
 * @typedef {{ dir: string, name: string, release: () => Promise<void> }} Place
 */

/**
 * The folder that holds the waiting tickets. It is keyed by the slot ports, so
 * runs that share a slot share a queue and nothing else does.
 * @param {number[]} ports
 * @returns {string}
 */
export function queueDir(ports) {
  const uid = process.getuid?.() ?? 0;
  return path.join(os.tmpdir(), `heavy-slots-${String(uid)}`, ports.join('-'));
}

/**
 * Join the queue. The ticket names a loopback port that this process listens
 * on, so the kernel closes it when the process dies and the ticket goes stale.
 * @param {string} dir
 * @returns {Promise<Place | null>} null when the folder cannot be written
 */
async function takePlace(dir) {
  const id = randomBytes(6).toString('hex');
  const server = net.createServer((socket) => {
    socket.on('error', () => {
      socket.destroy();
    });
    socket.end(`${id}\n`);
  });
  const port = await /** @type {Promise<number>} */ (
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen({ port: 0, host: HOST, exclusive: true }, () => {
        const address = server.address();
        resolve(typeof address === 'object' && address ? address.port : 0);
      });
    })
  );
  const name = `${String(Date.now()).padStart(15, '0')}-${id}.json`;
  const release = async () => {
    server.close();
    await unlink(path.join(dir, name)).catch(() => undefined);
  };
  try {
    await mkdir(dir, { recursive: true });
    const draft = path.join(dir, `.${name}`);
    await writeFile(draft, JSON.stringify({ port, id }));
    await rename(draft, path.join(dir, name));
  } catch {
    server.close();
    return null;
  }
  return { dir, name, release };
}

/**
 * @param {Ticket} ticket
 * @returns {Promise<boolean>} false when nothing answers with the ticket's id
 */
function isLive(ticket) {
  return new Promise((resolve) => {
    let text = '';
    const socket = net.connect({ port: ticket.port, host: HOST });
    socket.setTimeout(PEEK_TIMEOUT_MS, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('data', (chunk) => {
      text += chunk.toString();
    });
    socket.on('end', () => {
      resolve(text.trim() === ticket.id);
    });
    socket.on('error', () => {
      resolve(false);
    });
  });
}

/**
 * Count the live tickets older than this one and delete the dead ones.
 * @param {Place} place
 * @returns {Promise<number>}
 */
async function olderWaiters(place) {
  const names = (await readdir(place.dir))
    .filter((name) => name.endsWith('.json') && !name.startsWith('.'))
    .sort();
  const older = names.slice(0, Math.max(0, names.indexOf(place.name)));
  let live = 0;
  for (const name of older) {
    const file = path.join(place.dir, name);
    const ticket = await readTicket(file, name);
    if (ticket && (await isLive(ticket))) live += 1;
    else await unlink(file).catch(() => undefined);
  }
  return live;
}

/**
 * @param {string} file
 * @param {string} name
 * @returns {Promise<Ticket | null>}
 */
async function readTicket(file, name) {
  try {
    const parsed = /** @type {unknown} */ (
      JSON.parse(await readFile(file, 'utf8'))
    );
    const body = /** @type {{ port?: unknown, id?: unknown }} */ (parsed);
    if (typeof body.port !== 'number' || typeof body.id !== 'string') {
      return null;
    }
    return { name, port: body.port, id: body.id };
  } catch {
    return null;
  }
}

/**
 * Take one of the machine-wide slots. Each slot is a loopback port: the kernel
 * frees it when its holder dies, so a killed run never leaves a stale slot.
 * Waiters line up by ticket, and only the oldest ones try the port.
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
  const place = await takePlace(queueDir(ports));
  let told = false;
  try {
    for (;;) {
      const ahead = place ? await olderWaiters(place).catch(() => 0) : 0;
      if (ahead < ports.length) {
        for (const port of ports) {
          const server = await tryListen(port, info);
          if (server) return await holdSlot(server, port, place);
        }
      }
      if (!told) {
        told = true;
        const first = ports[0];
        options.onWait?.(first === undefined ? {} : await peek(first));
      }
      await pause(pollMs);
    }
  } catch (error) {
    await place?.release();
    throw error;
  }
}

/**
 * @param {net.Server} server
 * @param {number} port
 * @param {Place | null} place
 * @returns {Promise<Slot>}
 */
async function holdSlot(server, port, place) {
  /** @type {Set<import('node:net').Socket>} */
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await place?.release();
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
