import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contributions } from '../../src/data/profile';

const src = fileURLToPath(new URL('../../src', import.meta.url));

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

describe('contributions', () => {
  it('are listed newest first, with the year on every merged one', () => {
    for (const { repo, status, year } of contributions) {
      if (status === 'Merged') expect(year, repo).toBeDefined();
    }
    const years = contributions.flatMap(({ year }) => year ?? []);
    expect(years).toEqual(years.toSorted((a, b) => b - a));
  });
});

describe('private details', () => {
  it.each([
    ['an email address', /[\w.+-]+@[\w-]+\.\w+/],
    ['a phone number', /\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/],
  ])('no file under src/ contains %s', (_label, pattern) => {
    const offenders = filesUnder(src).filter((file) => pattern.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
