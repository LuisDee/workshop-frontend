import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  draftDocuments,
  OWNER_MARKER,
  policiesSchema,
} from '../lib/policies-schema';
import type { AppEnvironment } from './guard';

export function ownerTextProblem(
  root: string,
  environment: AppEnvironment,
): string | undefined {
  if (environment !== 'production') return undefined;
  const policies = policiesSchema.parse(
    JSON.parse(
      readFileSync(path.join(root, 'src/content/policies.json'), 'utf8'),
    ),
  );
  const drafts = draftDocuments(policies);
  if (drafts.length === 0) return undefined;
  const names = drafts.map((document) => document.id).join(', ');
  return `owner text guard: ${String(drafts.length)} placeholder(s) remain (${OWNER_MARKER}) in policies.json (${names})`;
}
