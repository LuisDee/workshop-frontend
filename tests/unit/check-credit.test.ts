import { expect, test } from 'vitest';
import { findCredit } from '../../scripts/check-credit.mjs';

test.each([
  'Co-Authored-By: Claude <noreply@anthropic.com>',
  'co-authored-by: Copilot <copilot@github.com>',
  'Co-authored-by: ChatGPT <noreply@openai.com>',
  'Co-Authored-By: Cursor Agent <cursor@cursor.com>',
  '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
  'Generated with Claude',
])('refuses the credit line %s', (line) => {
  expect(findCredit(`feat(page): add hero\n\nBody text.\n\n${line}\n`)).toBe(
    line,
  );
});

test('lets an ordinary message through', () => {
  expect(
    findCredit(
      'feat(page): add hero\n\nCo-Authored-By: Ada Lovelace <ada@example.com>\n',
    ),
  ).toBeUndefined();
});

test('lets a robot emoji inside a sentence through', () => {
  expect(
    findCredit('fix(page): swap the \u{1F916} icon for a plain one'),
  ).toBeUndefined();
});

test('lets a message that only mentions a tool in its subject through', () => {
  expect(
    findCredit('docs(agents): say how claude reads the plan'),
  ).toBeUndefined();
});
