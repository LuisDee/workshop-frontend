/**
 * The statements of a migration file, one by one: D1 prepares one at a time,
 * and a trigger's body holds semicolons of its own.
 * @param {string} sql
 * @returns {string[]}
 */
export function statementsOf(sql) {
  /** @type {string[]} */
  const statements = [];
  /** @type {string[]} */
  let buffer = [];
  for (const line of sql.split('\n')) {
    if (line.trim().startsWith('--') || line.trim() === '') continue;
    buffer.push(line);
    const inTrigger = /^\s*CREATE TRIGGER/i.test(buffer[0] ?? '');
    const done = inTrigger ? line.trim() === 'END;' : line.trim().endsWith(';');
    if (done) {
      statements.push(buffer.join('\n'));
      buffer = [];
    }
  }
  return statements;
}
