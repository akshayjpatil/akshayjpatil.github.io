import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const releases = defineCollection({
  loader: glob({
    base: './src/content/releases',
    pattern: '*.md',
    // The default id is a slug, which would drop the dots from "4.1.0".
    generateId: ({ entry }) => entry.replace(/\.md$/, ''),
  }),
  schema: ({ image }) =>
    z.object({
      version: z.string().regex(/^\d+\.\d+\.\d+$/),
      when: z.string(),
      title: z.string(),
      summary: z.string(),
      links: z.array(z.object({ label: z.string(), url: z.url() })).default([]),
      image: z.object({ src: image(), alt: z.string() }).optional(),
    }),
});

export const collections = { releases };
