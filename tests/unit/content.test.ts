import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../../src', import.meta.url));
const releasesDir = join(src, 'content', 'releases');

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

describe('releases', () => {
  const files = readdirSync(releasesDir).filter((name) => name.endsWith('.md'));

  it.each(['1.0.0', '2.0.0', '3.0.0', '4.0.0', '4.1.0', '4.2.0'])('includes %s', (version) => {
    expect(files).toContain(`${version}.md`);
  });

  it.each(files)('%s is named after its version', (name) => {
    const text = readFileSync(join(releasesDir, name), 'utf8');
    const version = /^version:\s*["'](\d+\.\d+\.\d+)["']\s*$/m.exec(text)?.[1];
    expect(`${version}.md`).toBe(name);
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
