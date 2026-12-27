import { bumps, type Bump } from '../data/bumps';
import { applyBump, dealRound, FIRST_VERSION, ROUND_SIZE, shareText, verdict } from '../lib/quiz';
import type { ReleaseKind } from '../lib/versions';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const versionNumber = find('[data-version]');
const game = find('[data-game]');
const step = find('[data-step]');
const change = find('[data-change]');
const choices = [...document.querySelectorAll<HTMLButtonElement>('[data-choice]')];
const keys = find('[data-keys]');
const result = find('[data-result]');
const next = find<HTMLButtonElement>('[data-next]');
const end = find('[data-end]');
const scoreText = find('[data-score]');
const verdictText = find('[data-verdict]');
const again = find<HTMLButtonElement>('[data-again]');
const copy = find<HTMLButtonElement>('[data-copy]');
const copied = find('[data-copied]');
const fallback = find<HTMLTextAreaElement>('[data-fallback]');

let round: Bump[] = [];
let index = 0;
let score = 0;
let version = FIRST_VERSION;
let answered = false;

function element(tag: string, text: string, className = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}

/** Turns the text between backticks into code elements. */
const withCode = (text: string) =>
  text.split('`').map((part, i) => (i % 2 ? element('code', part) : part));

/** Shows `version`. After a bump, the numbers that it changed are marked. */
function showVersion(bump?: ReleaseKind) {
  const firstChanged = bump ? ['major', 'minor', 'patch'].indexOf(bump) : 3;
  const visual = element('span', 'v');
  visual.ariaHidden = 'true';
  version.split('.').forEach((part, i) => {
    const className =
      i === firstChanged ? `changed bumped ${bump}` : i > firstChanged ? 'changed' : '';
    visual.append(i ? '.' : '', element('span', part, className));
  });
  // Screen readers get the number in one piece.
  versionNumber.replaceChildren(element('span', `v${version}`, 'visually-hidden'), visual);
}

function ask() {
  answered = false;
  step.textContent = `Change ${index + 1} of ${round.length}`;
  change.replaceChildren(...withCode(round[index].change));
  for (const button of choices) {
    button.disabled = false;
    delete button.dataset.picked;
    delete button.dataset.correct;
  }
  result.replaceChildren();
  keys.hidden = false;
  next.hidden = true;
  showVersion();
}

function answer(pick: ReleaseKind) {
  if (answered) return;
  answered = true;
  const { answer: correct, why } = round[index];
  const right = pick === correct;
  if (right) score++;
  version = applyBump(version, correct);
  showVersion(correct);

  result.replaceChildren(
    element('strong', right ? 'Correct.' : 'Not quite.'),
    `${right ? '' : ` You picked ${pick}.`} This is a ${correct} release. `,
    ...withCode(why),
    ` Now v${version}.`,
  );
  keys.hidden = true;
  next.textContent = index === round.length - 1 ? 'See your score' : 'Next';
  next.hidden = false;
  next.focus();
  for (const button of choices) {
    button.disabled = true;
    button.toggleAttribute('data-picked', button.dataset.choice === pick);
    button.toggleAttribute('data-correct', button.dataset.choice === correct);
  }
}

function start() {
  round = dealRound(bumps, ROUND_SIZE, Math.random);
  index = 0;
  score = 0;
  version = FIRST_VERSION;
  end.hidden = true;
  game.hidden = false;
  ask();
}

function finish() {
  scoreText.textContent = `${score} out of ${round.length}`;
  verdictText.textContent = verdict(score, round.length);
  copied.textContent = '';
  fallback.hidden = true;
  game.hidden = true;
  end.hidden = false;
  showVersion();
  scoreText.focus();
}

for (const button of choices) {
  button.addEventListener('click', () => answer(button.dataset.choice as ReleaseKind));
}

next.addEventListener('click', () => {
  index++;
  if (index === round.length) return finish();
  ask();
  change.focus();
});

again.addEventListener('click', () => {
  start();
  change.focus();
});

copy.addEventListener('click', async () => {
  const text = shareText(score, round.length);
  copied.textContent = '';
  try {
    await navigator.clipboard.writeText(text);
    fallback.hidden = true;
    copied.textContent = 'Copied to your clipboard.';
  } catch {
    copied.textContent = 'Your browser blocked copying. Here is the text to copy yourself.';
    fallback.value = text;
    fallback.hidden = false;
    fallback.focus();
    fallback.select();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.repeat) {
    // Holding Enter on an answer would go on to press "Next" as well.
    if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) event.preventDefault();
  }
});

// Only while focus is inside the game, so that single keys never act from elsewhere (WCAG 2.1.4).
game.addEventListener('keydown', (event) => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
  const button = choices[['1', '2', '3'].indexOf(event.key)];
  if (button) answer(button.dataset.choice as ReleaseKind);
});

start();
