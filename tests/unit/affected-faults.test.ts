import { expect, test } from 'vitest';
import { GATES } from '../../scripts/gates.mjs';
import {
  checkCheckFault,
  loadCheckFaults,
} from '../../scripts/lib/fault-registry.mjs';

const valid = {
  kind: 'affected',
  name: 'n',
  gate: 'lint',
  file: 'src/x.ts',
  content: 'x\n',
};

test('an affected fault names a real gate, in at least three folders', async () => {
  const faults = (await loadCheckFaults()).filter(
    (fault) => fault.kind === 'affected',
  );
  const gates = new Set(GATES.map((gate) => gate.name));
  const gatesNamed = new Set(faults.map((fault) => fault.gate));
  expect(faults.length).toBeGreaterThanOrEqual(3);
  for (const gate of gatesNamed) expect(gates.has(gate)).toBe(true);
  const folders = new Set(faults.map((fault) => fault.file.split('/')[0]));
  expect(folders.size).toBeGreaterThanOrEqual(3);
});

test('an affected fault with content or an edit is accepted', () => {
  expect(() => {
    checkCheckFault(valid);
  }).not.toThrow();
  expect(() => {
    checkCheckFault({
      ...valid,
      content: undefined,
      edit: { from: 'a', to: 'b' },
    });
  }).not.toThrow();
});

test.each([
  ['no gate', { ...valid, gate: undefined }, /needs gate/],
  ['no file', { ...valid, file: undefined }, /needs file/],
  ['neither content nor edit', { ...valid, content: undefined }, /exactly one/],
  [
    'both content and edit',
    { ...valid, edit: { from: 'a', to: 'b' } },
    /exactly one/,
  ],
])('an affected fault with %s is refused', (_label, fault, message) => {
  expect(() => {
    checkCheckFault(fault);
  }).toThrow(message);
});
