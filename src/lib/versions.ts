/** Ordering and visibility rules for release versions, written as "4.2.0". */

export type ReleaseKind = 'major' | 'minor' | 'patch';

/** Ascending numeric order, for use with `sort`. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

export function releaseKind(v: string): ReleaseKind {
  const [, minor, patch] = v.split('.').map(Number);
  if (patch !== 0) return 'patch';
  return minor !== 0 ? 'minor' : 'major';
}

/**
 * The available version that was asked for, or the latest one. `requested`
 * comes straight from the URL, so it can be anything.
 */
export function resolveVersion(requested: string | null, available: string[]): string {
  const wanted = requested?.replace(/^v/, '');
  if (wanted && available.includes(wanted)) return wanted;
  const latest = [...available].sort(compareVersions).at(-1);
  if (latest === undefined) throw new Error('No versions are available');
  return latest;
}

/** Whether something added in version `since` exists at version `current`. */
export function isVisibleAt(since: string, current: string): boolean {
  return compareVersions(since, current) <= 0;
}

/** The highest major release at or below `v`. */
export function majorOf(v: string, available: string[]): string {
  const major = available
    .filter((other) => releaseKind(other) === 'major' && isVisibleAt(other, v))
    .sort(compareVersions)
    .at(-1);
  if (major === undefined) throw new Error(`No major release at or below ${v}`);
  return major;
}
