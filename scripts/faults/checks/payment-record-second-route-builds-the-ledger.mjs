/** @type {import('../../lib/fault-registry.mjs').CommandFault} */
const fault = {
  kind: 'command',
  name: 'payment record: a second route builds the ledger',
  file: 'src/pages/api/client-error.ts',
  edit: {
    from: `export const prerender = false;`,
    to: `export const prerender = false;
import { createD1Ledger } from '../../record/d1-ledger';
void createD1Ledger;`,
  },
  command: 'test:unit -- tests/unit/record-append-only.test.ts',
};

export default fault;
