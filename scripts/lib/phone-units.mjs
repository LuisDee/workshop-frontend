import { loadPhoneFaults } from './fault-registry.mjs';

/** @typedef {import('./fault-registry.mjs').GateFault} GateFault */

/**
 * @param {GateFault[]} faults
 * @returns {GateFault[]}
 */
export function phoneUnits(faults) {
  return faults.flatMap((fault) => {
    const { shards } = fault;
    if (shards === undefined) return [fault];
    return Array.from({ length: shards }, (_, at) => {
      const part = `${String(at + 1)}/${String(shards)}`;
      return {
        ...fault,
        command: `${fault.command} -- --shard=${part}`,
        name: `${fault.name} (shard ${part})`,
      };
    });
  });
}

export async function phoneUnitCount() {
  return phoneUnits(await loadPhoneFaults()).length;
}
