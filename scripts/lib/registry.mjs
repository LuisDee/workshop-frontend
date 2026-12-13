import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * @param {unknown} error
 * @returns {string}
 */
function reason(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Any problem throws and names the file.
 *
 * @template T
 * @param {string} dir
 * @param {{ label: string; check?: (entry: T) => void }} options
 * @returns {Promise<T[]>}
 */
export async function loadRegistry(dir, { label, check }) {
  /** @type {import('node:fs').Dirent[]} */
  let found;
  try {
    found = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    throw new Error(
      `Cannot read the ${label} folder ${dir}: ${reason(error)}`,
      {
        cause: error,
      },
    );
  }
  const stray = found.find(
    (item) => !(item.isFile() && item.name.endsWith('.mjs')),
  );
  if (stray !== undefined) {
    throw new Error(
      `The ${label} folder ${dir} holds ${stray.name}, which is not a .mjs file. Rename it or move it out.`,
    );
  }
  const files = found.map((item) => item.name).sort();
  if (files.length === 0) {
    throw new Error(`The ${label} folder ${dir} has no .mjs files`);
  }
  /** @type {(href: string) => Promise<{ default?: T }>} */
  const importFile = (href) => import(href);
  /** @type {T[]} */
  const entries = [];
  /** @type {Map<string, string>} */
  const owners = new Map();
  for (const file of files) {
    /** @type {{ default?: T }} */
    let loaded;
    try {
      loaded = await importFile(pathToFileURL(path.join(dir, file)).href);
    } catch (error) {
      throw new Error(`Cannot load ${label} file ${file}: ${reason(error)}`, {
        cause: error,
      });
    }
    if (loaded.default === undefined) {
      throw new Error(`The ${label} file ${file} has no default export`);
    }
    const entry = loaded.default;
    try {
      check?.(entry);
    } catch (error) {
      throw new Error(
        `The ${label} file ${file} is invalid: ${reason(error)}`,
        {
          cause: error,
        },
      );
    }
    const name = /** @type {{ name?: unknown }} */ (entry).name;
    if (typeof name === 'string') {
      const first = owners.get(name);
      if (first !== undefined) {
        throw new Error(
          `The ${label} name ${name} is used by both ${first} and ${file}`,
        );
      }
      owners.set(name, file);
    }
    entries.push(entry);
  }
  return entries;
}
