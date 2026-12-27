import type { ReleaseKind } from '../lib/versions';

/** A change to an imaginary library, and the release it calls for. */
export interface Bump {
  id: string;
  /** Text between backticks is shown as code, here and in `why`. */
  change: string;
  answer: ReleaseKind;
  why: string;
}

export const bumps: Bump[] = [
  {
    id: 'renamed-prop',
    change: 'A prop named `color` is renamed to `tone`, and the old name stops working.',
    answer: 'major',
    why: 'Code that passes `color` now breaks.',
  },
  {
    id: 'removed-component',
    change: 'A deprecated `LegacyModal` component is finally removed.',
    answer: 'major',
    why: 'Removing something public breaks anyone still using it, even after a deprecation notice.',
  },
  {
    id: 'required-callback',
    change: 'An optional `onClose` callback becomes required.',
    answer: 'major',
    why: 'Existing uses that leave it out are no longer valid.',
  },
  {
    id: 'throws-error',
    change: 'A function that returned `null` for no result now throws an error.',
    answer: 'major',
    why: 'Callers that checked for `null` will now crash.',
  },
  {
    id: 'new-component',
    change: 'A new `Tooltip` component is added.',
    answer: 'minor',
    why: 'New functionality that leaves existing code alone.',
  },
  {
    id: 'optional-prop',
    change: '`Button` gains an optional `loading` prop.',
    answer: 'minor',
    why: 'Existing uses keep working, and there is something new to opt into.',
  },
  {
    id: 'deprecated-prop',
    change: 'A prop is marked deprecated but still works as before.',
    answer: 'minor',
    why: 'Semantic versioning asks for a minor release when something public is deprecated.',
  },
  {
    id: 'wider-input',
    change: 'A date formatter now also accepts ISO strings, alongside `Date` objects.',
    answer: 'minor',
    why: 'The public input widens without breaking current callers.',
  },
  {
    id: 'dropdown-fix',
    change: 'A dropdown that closed on the first click now stays open as documented.',
    answer: 'patch',
    why: 'A backwards compatible bug fix.',
  },
  {
    id: 'memory-leak',
    change: 'A memory leak in a resize listener is fixed, with no API change.',
    answer: 'patch',
    why: 'Behaviour you rely on is unchanged; a fault is gone.',
  },
  {
    id: 'faster-rendering',
    change: 'Rendering is made 30% faster by memoising internally.',
    answer: 'patch',
    why: 'Internal improvement with the same public API and behaviour.',
  },
  {
    id: 'error-typo',
    change: 'A typo in an error message is corrected.',
    answer: 'patch',
    why: 'A small fix that changes nothing callers should depend on.',
  },
];
