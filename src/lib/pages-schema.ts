import { z } from 'astro/zod';

export const OWNER_MARKER = 'OWNER TO CONFIRM';

const text = z.string().trim().min(1);

export const blockSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), text }),
  z.strictObject({ kind: z.literal('placeholder'), text }),
  z.strictObject({ kind: z.literal('contact') }),
  z.strictObject({
    kind: z.literal('link'),
    text,
    href: z.string().regex(/^\/[a-z0-9-]*$/, 'use an internal path'),
  }),
]);

export const pageSchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use kebab-case'),
  title: text,
  description: text,
  order: z.number().int().nonnegative(),
  sections: z
    .array(z.strictObject({ heading: text, blocks: z.array(blockSchema) }))
    .min(1),
});

export type Block = z.output<typeof blockSchema>;
export type Page = z.output<typeof pageSchema>;

export interface PlaceholderSpot {
  name: string;
  heading: string;
}

export function findPlaceholders(
  pages: readonly { name: string; page: Page }[],
): PlaceholderSpot[] {
  return pages.flatMap(({ name, page }) =>
    page.sections.flatMap(({ heading, blocks }) =>
      blocks
        .filter((block) => block.kind === 'placeholder')
        .map(() => ({ name, heading })),
    ),
  );
}
