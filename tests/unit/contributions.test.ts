import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import saved from '../../src/data/contributions.json';
import {
  fetchPulls,
  formatDate,
  loadContributions,
  summarize,
  totalLine,
  windowStart,
  type Pull,
} from '../../src/lib/contributions';

const now = new Date('2026-12-29T12:00:00Z');

const pull = (repo: string, number: number, createdAt: string, mergedAt: string | null = null): Pull => ({
  repo,
  number,
  title: `Pull ${number}`,
  createdAt,
  mergedAt,
});

const item = (number: number, state = 'open', merged_at: string | null = null) => ({
  repository_url: 'https://api.github.com/repos/them/thing',
  number,
  title: `Pull ${number}`,
  state,
  created_at: '2026-05-01T00:00:00Z',
  pull_request: { merged_at },
});

const answer = (body: unknown, status = 200) => vi.fn(async () => Response.json(body, { status }));

describe('summarize', () => {
  it('keeps the last 24 months, counting the first day', () => {
    expect(windowStart(now)).toBe('2024-12-29');
    const { repos } = summarize(
      [pull('a/a', 1, '2024-12-28T23:59:59Z'), pull('a/a', 2, '2024-12-29T00:00:00Z')],
      now,
    );
    expect(repos.flatMap(({ pulls }) => pulls.map(({ number }) => number))).toEqual([2]);
  });

  it('groups by project, newest first, and counts', () => {
    const summary = summarize(
      [
        pull('a/a', 1, '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'),
        pull('b/b', 2, '2026-02-01T00:00:00Z'),
        pull('a/a', 3, '2026-03-01T00:00:00Z'),
      ],
      now,
    );
    expect(summary.repos.map(({ repo, pulls }) => [repo, pulls.map(({ number }) => number)])).toEqual([
      ['a/a', [3, 1]],
      ['b/b', [2]],
    ]);
    expect(totalLine(summary)).toBe(
      '3 pull requests to 2 projects in the last two years: 1 merged, 2 open.',
    );
    expect(totalLine({ ...summary, open: 0, repos: summary.repos.slice(1) })).toMatch(
      /^1 pull request to 1 project /,
    );
  });
});

describe('fetchPulls', () => {
  it('asks only for public pull requests to other people, and drops the ones closed unmerged', async () => {
    const get = answer({
      total_count: 3,
      incomplete_results: false,
      items: [item(1), item(2, 'closed'), item(3, 'closed', '2026-05-02T00:00:00Z')],
    });
    const pulls = await fetchPulls('token', now, get);
    expect(pulls.map(({ repo, number }) => [repo, number])).toEqual([
      ['them/thing', 1],
      ['them/thing', 3],
    ]);
    const [url, init] = get.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).searchParams.get('q')).toBe(
      'author:akshayjpatil type:pr is:public -user:akshayjpatil created:>=2024-12-29',
    );
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer token');
  });

  it('reads every page', async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ total_count: 2, items: [item(1)] }))
      .mockResolvedValueOnce(Response.json({ total_count: 2, items: [item(2)] }));
    expect(await fetchPulls('token', now, get)).toHaveLength(2);
    expect(new URL(get.mock.calls[1][0]).searchParams.get('page')).toBe('2');
  });
});

describe('loadContributions', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => void vi.restoreAllMocks());

  it('uses the saved copy without asking when there is no token', async () => {
    const get = answer({});
    expect(await loadContributions(saved, { token: '', now, get })).toEqual(summarize(saved, now));
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    ['an error', answer({}, 403)],
    ['an incomplete answer', answer({ total_count: 1, incomplete_results: true, items: [item(1)] })],
    ['an unreadable pull request', answer({ total_count: 1, items: [{ ...item(1), title: null }] })],
    ['no network', vi.fn(async () => Promise.reject(new TypeError('fetch failed')))],
  ])('falls back to the saved copy after %s', async (_label, get) => {
    expect(await loadContributions(saved, { token: 'token', now, get })).toEqual(summarize(saved, now));
    expect(get).toHaveBeenCalledOnce();
    expect(console.warn).toHaveBeenCalledOnce();
  });
});

it('dates do not depend on the time zone', () => {
  expect(formatDate('2026-04-08T00:10:00Z')).toBe('Apr 8, 2026');
});
