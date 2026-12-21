import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  buildCopy,
  editJson,
  removeCopy,
  type SiteCopy,
} from './support/build-copy';

const MARK = /<mark data-owner-text[^>]*>OWNER TO CONFIRM<\/mark>/g;
let copy: SiteCopy;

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
  removeCopy(copy);
});

function marks(page: string) {
  return copy.read(page).match(MARK)?.length ?? 0;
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

  test('the home page marks only the unapproved document', () => {
    expect(marks('index.html')).toBe(1);
  });
});
