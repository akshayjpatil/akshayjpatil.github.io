/** Pull requests to other people's projects, from GitHub or from the saved copy. */

const AUTHOR = 'akshayjpatil';
const MONTHS = 24;
const PER_PAGE = 100;

export interface Pull {
  /** The project it was made to, as "owner/name" on GitHub. */
  repo: string;
  number: number;
  title: string;
  createdAt: string;
  /** When it was merged, or null while it is open. */
  mergedAt: string | null;
}

export interface Summary {
  merged: number;
  open: number;
  /** Projects in order of their newest pull request, each with its newest first. */
  repos: { repo: string; pulls: Pull[] }[];
}

/** The day, as YYYY-MM-DD, of the oldest pull request that is still shown. */
export function windowStart(now: Date) {
  const start = new Date(now);
  start.setUTCMonth(start.getUTCMonth() - MONTHS);
  return start.toISOString().slice(0, 10);
}

export function summarize(pulls: Pull[], now: Date): Summary {
  const start = windowStart(now);
  const recent = pulls
    .filter(({ createdAt }) => createdAt.slice(0, 10) >= start)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const repos = Map.groupBy(recent, ({ repo }) => repo);
  const merged = recent.filter(({ mergedAt }) => mergedAt).length;
  return {
    merged,
    open: recent.length - merged,
    repos: [...repos].map(([repo, pulls]) => ({ repo, pulls })),
  };
}

interface SearchItem {
  repository_url: string;
  number: number;
  title: string;
  state: string;
  created_at: string;
  pull_request: { merged_at: string | null };
}

/** Reads one search result. Gives null for one that was closed without being merged. */
function toPull(item: SearchItem): Pull | null {
  const repo = /\/repos\/([\w.-]+\/[\w.-]+)$/.exec(item.repository_url)?.[1];
  const mergedAt = item.pull_request.merged_at;
  if (
    !repo ||
    !Number.isInteger(item.number) ||
    typeof item.title !== 'string' ||
    Number.isNaN(Date.parse(item.created_at)) ||
    (mergedAt && Number.isNaN(Date.parse(mergedAt)))
  ) {
    throw new Error('GitHub sent a pull request that cannot be read');
  }
  if (!mergedAt && item.state !== 'open') return null;
  return { repo, number: item.number, title: item.title, createdAt: item.created_at, mergedAt };
}

export async function fetchPulls(token: string, now: Date, get = fetch): Promise<Pull[]> {
  // is:public matters: a token that can see private projects must not publish their titles.
  const query = `author:${AUTHOR} type:pr is:public -user:${AUTHOR} created:>=${windowStart(now)}`;
  const items: SearchItem[] = [];
  for (let page = 1, total = Infinity; items.length < total; page++) {
    const params = new URLSearchParams({ q: query, per_page: `${PER_PAGE}`, page: `${page}` });
    const response = await get(`https://api.github.com/search/issues?${params}`, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const body = await response.json();
    if (body.incomplete_results || !Array.isArray(body.items)) {
      throw new Error('GitHub sent an incomplete answer');
    }
    items.push(...body.items);
    total = body.items.length ? body.total_count : 0;
  }
  return items.map(toPull).filter((pull) => pull !== null);
}

/** Asks GitHub when there is a token, and falls back to the saved copy if that fails. */
export async function loadContributions(
  saved: Pull[],
  { token, now, get }: { token?: string; now: Date; get?: typeof fetch },
): Promise<Summary> {
  let pulls = saved;
  if (token) {
    try {
      pulls = await fetchPulls(token, now, get);
    } catch (error) {
      console.warn(`Using the saved contributions: ${error instanceof Error ? error.message : error}`);
    }
  }
  return summarize(pulls, now);
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export function totalLine({ merged, open, repos }: Summary) {
  const pulls = count(merged + open, 'pull request');
  return `${pulls} to ${count(repos.length, 'project')} in the last two years: ${merged} merged, ${open} open.`;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
