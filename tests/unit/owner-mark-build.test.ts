import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  buildCopy,
  editJson,
  removeCopy,
  type SiteCopy,
} from './support/build-copy';

const MARK = /<mark data-owner-text[^>]*>OWNER TO CONFIRM<\/mark>/g;
let copy: SiteCopy | undefined;

beforeAll(() => {
  copy = buildCopy({
    env: { OFFLINE: 'true' },
    edit: (dir) => {
      editJson(path.join(dir, 'src/content/policies.json'), (policies) => {
        const documents = policies.documents as {
          id: string;
          approved: boolean;
        }[];
        const privacy = documents.find((entry) => entry.id === 'privacy');
        if (!privacy) throw new Error('no privacy document');
        privacy.approved = false;
      });
    },
  });
}, 600_000);

afterAll(() => {
  if (copy) removeCopy(copy);
});

function built(page: string) {
  if (!copy) throw new Error('the site copy was not built');
  return copy.read(page);
}

function marks(page: string) {
  return built(page).match(MARK)?.length ?? 0;
}

/** The home page holds one dialog per document: count the marks inside one. */
function marksInSheet(id: string) {
  const sheet = new RegExp(
    `<dialog[^>]*\\bid="m-${id}"[^>]*>[\\s\\S]*?</dialog>`,
  ).exec(built('index.html'));
  if (!sheet) throw new Error(`no sheet for ${id} on the home page`);
  return sheet[0].match(MARK)?.length ?? 0;
}

describe('the owner mark on a built site with one document unapproved', () => {
  test('the unapproved document page carries the mark once', () => {
    expect(marks('privacy/index.html')).toBe(1);
  });

  test.each(['refund', 'terms', 'faq'])(
    'the approved %s page carries no mark',
    (id) => {
      expect(marks(`${id}/index.html`)).toBe(0);
    },
  );

  test('the home page marks the sheet of the unapproved document', () => {
    expect(marksInSheet('privacy')).toBe(1);
  });

  test.each(['refund', 'terms', 'faq'])(
    'the home page sheet of the approved %s document carries no mark',
    (id) => {
      expect(marksInSheet(id)).toBe(0);
    },
  );

  test('the home page carries the mark once in all', () => {
    expect(marks('index.html')).toBe(1);
  });
});
