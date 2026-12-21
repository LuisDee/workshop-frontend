import { z } from 'astro/zod';
import { POLICY_LINKS } from './policy-links';

export const OWNER_MARKER = 'OWNER TO CONFIRM';

const text = z.string().trim().min(1);

export const policyDocumentSchema = z.strictObject({
  id: z.enum(POLICY_LINKS.map((link) => link.id)),
  title: text,
  description: text,
  layout: z.enum(['terms', 'faq']),
  lead: text.optional(),
  approved: z.boolean(),
  entries: z.array(z.strictObject({ heading: text, text })).min(1),
});

export const policiesSchema = z
  .strictObject({ documents: z.array(policyDocumentSchema) })
  .check((ctx) => {
    const ids = ctx.value.documents.map((document) => document.id);
    const wanted = POLICY_LINKS.map((link) => link.id);
    if (ids.join() !== wanted.join()) {
      ctx.issues.push({
        code: 'custom',
        message: `documents must be ${wanted.join(', ')} in that order`,
        input: ids,
        path: ['documents'],
      });
    }
  });

export type PolicyDocument = z.output<typeof policyDocumentSchema>;
export type Policies = z.output<typeof policiesSchema>;

export function draftDocuments(policies: Policies): PolicyDocument[] {
  return policies.documents.filter((document) => !document.approved);
}
