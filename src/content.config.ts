import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { releaseKind } from './lib/versions';

const releases = defineCollection({
  loader: glob({
    base: './src/content/releases',
    pattern: '*.md',
    // The default id is a slug, which would drop the dots from "4.1.0".
    generateId: ({ entry }) => entry.replace(/\.md$/, ''),
  }),
  schema: ({ image }) =>
    z
      .object({
        version: z.string().regex(/^\d+\.\d+\.\d+$/),
        when: z.string(),
        title: z.string(),
        organization: z.string().optional(),
        location: z.string().optional(),
        summary: z.string(),
        /** Role and place shown in the header while this major is current. */
        roleThen: z.string().optional(),
        placeThen: z.string().optional(),
        links: z.array(z.object({ label: z.string(), url: z.url() })).default([]),
        image: z.object({ src: image(), alt: z.string() }).optional(),
      })
      .refine(
        (release) =>
          releaseKind(release.version) !== 'major' || (release.roleThen && release.placeThen),
        { message: 'A major release needs both roleThen and placeThen', path: ['roleThen'] },
      ),
});

export const collections = { releases };
