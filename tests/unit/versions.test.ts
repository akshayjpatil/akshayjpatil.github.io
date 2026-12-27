import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  isVisibleAt,
  majorOf,
  releaseKind,
  resolveVersion,
} from '../../src/lib/versions';

const all = ['1.0.0', '2.0.0', '3.0.0', '4.0.0', '4.1.0', '4.2.0'];

describe('compareVersions', () => {
  it('sorts numerically, so 4.10.0 is above 4.9.0', () => {
    expect(['4.9.0', '4.10.0', '4.0.0'].sort(compareVersions)).toEqual(['4.0.0', '4.9.0', '4.10.0']);
  });
});

describe('releaseKind', () => {
  it('names major, minor and patch releases', () => {
    expect([releaseKind('4.0.0'), releaseKind('4.1.0'), releaseKind('4.1.1')]).toEqual([
      'major',
      'minor',
      'patch',
    ]);
  });
});

describe('resolveVersion', () => {
  it('accepts an available version, with or without a leading v', () => {
    expect(resolveVersion('v3.0.0', all)).toBe('3.0.0');
    expect(resolveVersion('4.1.0', all)).toBe('4.1.0');
  });

  it('falls back to the highest version for anything else', () => {
    for (const bad of [null, '', 'banana', '9.9.9', '<script>']) {
      expect(resolveVersion(bad, all)).toBe('4.2.0');
    }
  });

  it('finds the highest version whatever order it is given', () => {
    expect(resolveVersion(null, ['4.9.0', '4.10.0', '1.0.0'])).toBe('4.10.0');
  });
});

describe('isVisibleAt', () => {
  it('hides items added after the current version', () => {
    expect(isVisibleAt('4.0.0', '3.0.0')).toBe(false);
    expect(isVisibleAt('3.0.0', '3.0.0')).toBe(true);
    expect(isVisibleAt('3.0.0', '4.2.0')).toBe(true);
  });
});

describe('majorOf', () => {
  it('finds the major release a version belongs to', () => {
    expect(majorOf('4.2.0', all)).toBe('4.0.0');
    expect(majorOf('3.0.0', all)).toBe('3.0.0');
  });
});
