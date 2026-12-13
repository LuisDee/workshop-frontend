import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { imageRef, siteSchema, workshopSchema } from './lib/content-schema';

const workshops = defineCollection({
  loader: glob({
    pattern: '*.json',
    base: './src/content/workshops',
    generateId: ({ entry }) => entry.replace(/\.json$/, ''),
  }),
  schema: workshopSchema,
});

const site = defineCollection({
  loader: glob({
    pattern: 'site.json',
    base: './src/content',
    generateId: ({ entry }) => entry.replace(/\.json$/, ''),
  }),
  schema: siteSchema,
});

const images = defineCollection({
  loader: glob({
    pattern: '*.json',
    base: './src/content/images',
    generateId: ({ entry }) => entry.replace(/\.json$/, ''),
  }),
  schema: ({ image }) => imageRef(image),
});

export const collections = { workshops, site, images };
