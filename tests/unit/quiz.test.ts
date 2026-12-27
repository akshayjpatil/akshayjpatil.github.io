import { describe, expect, it } from 'vitest';
import { bumps } from '../../src/data/bumps';
import { applyBump, dealRound, pickRound, shareText, verdict } from '../../src/lib/quiz';

/** A small seeded generator (mulberry32), so that a failing round can be replayed. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

describe('the pool', () => {
  it('has unique ids and changes', () => {
    expect(new Set(bumps.map(({ id }) => id)).size).toBe(bumps.length);
    expect(new Set(bumps.map(({ change }) => change)).size).toBe(bumps.length);
  });

  it('has four of each answer', () => {
    for (const kind of ['major', 'minor', 'patch']) {
      expect(bumps.filter(({ answer }) => answer === kind)).toHaveLength(4);
    }
  });

  it('closes every backtick', () => {
    for (const { change, why } of bumps) {
      expect(change.split('`').length % 2, change).toBe(1);
      expect(why.split('`').length % 2, why).toBe(1);
    }
  });
});

describe('pickRound', () => {
  const pool = ['a', 'b', 'c', 'd', 'e'];

  it('picks the asked number without repeats', () => {
    for (let seed = 0; seed < 200; seed++) {
      const round = pickRound(pool, 3, seeded(seed));
      expect(round).toHaveLength(3);
      expect(new Set(round).size).toBe(3);
      expect(pool).toEqual(expect.arrayContaining(round));
    }
  });

  it('caps the size at the pool length', () => {
    expect(pickRound(pool, 99, seeded(1)).sort()).toEqual(pool);
    expect(pickRound([], 3, seeded(1))).toEqual([]);
  });

  it('leaves the pool as it was', () => {
    pickRound(pool, 5, seeded(1));
    expect(pool).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('can put any item first', () => {
    const firsts = Array.from({ length: 200 }, (_, seed) => pickRound(pool, 1, seeded(seed))[0]);
    expect(new Set(firsts).size).toBe(pool.length);
  });
});

describe('dealRound', () => {
  it('has 8 different changes and at least one of each answer', () => {
    for (let seed = 0; seed < 5000; seed++) {
      const round = dealRound(bumps, 8, seeded(seed));
      expect(new Set(round.map(({ id }) => id)).size).toBe(8);
      expect(new Set(round.map(({ answer }) => answer)).size, `seed ${seed}`).toBe(3);
    }
  });

  it('does not give the answers away by their order', () => {
    const firsts = Array.from({ length: 200 }, (_, s) => dealRound(bumps, 8, seeded(s))[0].answer);
    expect(new Set(firsts).size).toBe(3);
  });
});

describe('applyBump', () => {
  it.each([
    ['1.4.2', 'major', '2.0.0'],
    ['1.4.2', 'minor', '1.5.0'],
    ['1.4.2', 'patch', '1.4.3'],
    ['1.9.9', 'minor', '1.10.0'],
    ['1.4.9', 'patch', '1.4.10'],
    ['9.0.0', 'major', '10.0.0'],
  ] as const)('%s and a %s change make %s', (version, bump, next) => {
    expect(applyBump(version, bump)).toBe(next);
  });
});

it('shareText gives the score and the address', () => {
  expect(shareText(6, 8)).toBe(
    'I scored 6/8 guessing version bumps. https://akshayjpatil.github.io/play/',
  );
});

it('verdict saves full praise for a full score', () => {
  const verdicts = Array.from({ length: 9 }, (_, score) => verdict(score, 8));
  expect(verdicts.filter((text) => text === verdicts[8])).toHaveLength(1);
  expect(verdicts[0]).not.toBe(verdicts[7]);
});
