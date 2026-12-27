import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compareVersions } from '../../src/lib/versions';

// Releases get added over time, so tests read what to expect from the content.
const releasesDir = fileURLToPath(new URL('../../src/content/releases', import.meta.url));

/** Every release version, newest first. */
export const versions = readdirSync(releasesDir)
  .filter((name) => name.endsWith('.md'))
  .map((name) => name.replace(/\.md$/, ''))
  .sort((a, b) => compareVersions(b, a));

/** A one-line YAML value: double-quoted, single-quoted or unquoted. */
export function readField(text: string, name: string): string {
  const line = new RegExp(`^${name}:[ \\t]*(?:"(.*)"|'(.*)'|(.*?))[ \\t]*$`, 'm').exec(text);
  const value = line?.[1] ?? line?.[2]?.replaceAll("''", "'") ?? line?.[3];
  if (!value) throw new Error(`No ${name} found`);
  return value;
}

export const field = (version: string, name: string) =>
  readField(readFileSync(`${releasesDir}/${version}.md`, 'utf8'), name);
