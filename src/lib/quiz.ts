/** Rules of the "Guess the version bump" game. */

import type { ReleaseKind } from './versions';

export const FIRST_VERSION = '1.4.2';
export const ROUND_SIZE = 8;

/** Up to `size` items in random order, without repeats. `random` works like `Math.random`. */
export function pickRound<T>(pool: T[], size: number, random: () => number): T[] {
  const items = [...pool];
  const count = Math.min(size, items.length);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(random() * (items.length - i));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items.slice(0, count);
}

/** A round in which every answer that the pool has comes up at least once. */
export function dealRound<T extends { answer: ReleaseKind }>(
  pool: T[],
  size: number,
  random: () => number,
): T[] {
  const answers = [...new Set(pool.map(({ answer }) => answer))];
  const oneOfEach = answers.flatMap((kind) =>
    pickRound(pool.filter(({ answer }) => answer === kind), 1, random),
  );
  const others = pool.filter((item) => !oneOfEach.includes(item));
  const round = [...oneOfEach, ...pickRound(others, size - oneOfEach.length, random)];
  return pickRound(round, size, random);
}

export function applyBump(version: string, bump: ReleaseKind): string {
  const [major, minor, patch] = version.split('.').map(Number);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export function shareText(score: number, total: number): string {
  return `I scored ${score}/${total} guessing version bumps. https://akshayjpatil.github.io/play/`;
}

export function verdict(score: number, total: number): string {
  if (score === total) return 'Every release went out with the right number.';
  if (score >= total * 0.75) return 'Nearly every release went out with the right number.';
  if (score >= total * 0.4) return 'Some of those releases would have surprised people.';
  return 'Version numbers are harder than they look. Another round will help.';
}
