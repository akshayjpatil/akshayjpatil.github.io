import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { profile } from '../../src/data/profile';

const src = fileURLToPath(new URL('../../src', import.meta.url));

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

describe('values the owner sets', () => {
  it('credlyUrl is empty or the address of a Credly profile', () => {
    expect(profile.credlyUrl).toMatch(/^$|^https:\/\/www\.credly\.com\/users\/[\w.-]+(\/badges)?\/?$/);
  });

  it('web3formsKey is empty or an access key', () => {
    expect(profile.web3formsKey).toMatch(/^$|^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i);
  });
});

it('no page puts unescaped HTML into itself', () => {
  const offenders = filesUnder(src).filter((file) =>
    /set:html|innerHTML/.test(readFileSync(file, 'utf8')),
  );
  expect(offenders).toEqual([]);
});

describe('private details', () => {
  it.each([
    ['an email address', /[\w.+-]+@[\w-]+\.\w+/],
    ['a phone number', /\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/],
  ])('no file under src/ contains %s', (_label, pattern) => {
    // A picture's bytes can look like anything.
    const texts = filesUnder(src).filter((file) => !file.endsWith('.avif'));
    const offenders = texts.filter((file) => pattern.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
