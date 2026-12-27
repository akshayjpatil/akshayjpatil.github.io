import { isVisibleAt, majorOf, resolveVersion } from '../lib/versions';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const picker = find<HTMLSelectElement>('[data-version-picker]');
const backToLatest = find<HTMLButtonElement>('[data-back-to-latest]');
const latestLabel = find('[data-latest-label]');
const role = find('[data-role]');
const place = find('[data-place]');
const announcement = find('[data-announcement]');

const versions = [...picker.options].map((option) => option.value);
const latest = resolveVersion(null, versions);

const versionInUrl = () =>
  resolveVersion(new URLSearchParams(location.search).get('v'), versions);

/** Makes the page look the way it did at `version`. */
function show(version: string) {
  picker.value = version;
  const { roleThen, placeThen } = picker.selectedOptions[0].dataset;
  role.textContent = roleThen!;
  place.textContent = placeThen!;

  for (const element of document.querySelectorAll<HTMLElement>('[data-since]')) {
    element.hidden = !isVisibleAt(element.dataset.since!, version);
  }
  for (const section of document.querySelectorAll<HTMLElement>('[data-section]')) {
    section.hidden = !section.querySelector('[data-since]:not([hidden])');
  }
  backToLatest.hidden = version === latest;
  latestLabel.hidden = version !== latest;

  // Whatever else the visitor has opened stays open.
  const major = majorOf(version, versions);
  document
    .querySelector(`[data-release][data-since="${major}"] details`)
    ?.setAttribute('open', '');
}

function announce(version: string) {
  announcement.textContent = `Showing v${version}, ${role.textContent}`;
}

/** `replace` updates the current history entry instead of adding one. */
function goTo(version: string, replace = false) {
  show(version);
  announce(version);
  const url = new URL(location.href);
  if (version === latest) url.searchParams.delete('v');
  else url.searchParams.set('v', version);
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
}

// Arrow keys on the closed dropdown fire a change per press. A quick run of
// them counts as one change, so the back button skips the versions in between.
const RUN_GAP_MS = 1000;
let lastPick = -Infinity;

picker.addEventListener('change', () => {
  const now = performance.now();
  goTo(picker.value, now - lastPick < RUN_GAP_MS);
  lastPick = now;
});

backToLatest.addEventListener('click', () => {
  lastPick = -Infinity;
  goTo(latest);
  // The button has just disappeared, so hand its focus on.
  picker.focus();
});

window.addEventListener('popstate', () => {
  lastPick = -Infinity;
  show(versionInUrl());
  announce(picker.value);
});

show(versionInUrl());
document.documentElement.dataset.ready = '';
document.documentElement.style.visibility = '';
