import { expect, test, type Page } from '@playwright/test';
import { bumps } from '../../src/data/bumps';
import { applyBump, shareText } from '../../src/lib/quiz';
import type { ReleaseKind } from '../../src/lib/versions';

const kinds: ReleaseKind[] = ['major', 'minor', 'patch'];
const names = { major: 'Major', minor: 'Minor', patch: 'Patch' };
const plain = (text: string) => text.replaceAll('`', '');

const question = (page: Page) => page.locator('[data-change]');
const version = (page: Page) => page.locator('[data-version]');
const result = (page: Page) => page.locator('[data-result]');
const choice = (page: Page, kind: ReleaseKind) =>
  page.getByRole('button', { name: names[kind], exact: true });
const next = (page: Page) => page.getByRole('button', { name: /^(Next|See your score)$/ });
const score = (page: Page) => page.getByRole('heading', { name: /^\d out of 8$/ });

async function currentBump(page: Page) {
  const text = await question(page).innerText();
  const bump = bumps.find(({ change }) => plain(change) === text);
  expect(bump, text).toBeDefined();
  return bump!;
}

const wrongFor = (answer: ReleaseKind) => kinds.find((kind) => kind !== answer)!;

/** Plays all 8 changes, getting those listed in `misses` wrong. */
async function playRound(page: Page, misses: number[], how: 'click' | 'keyboard' = 'click') {
  let expected = '1.4.2';
  const seen = new Set<string>();
  // Digits only work from inside the game.
  if (how === 'keyboard') await question(page).focus();
  for (let i = 0; i < 8; i++) {
    await expect(page.getByText(`Change ${i + 1} of 8`)).toBeVisible();
    const { id, answer, why } = await currentBump(page);
    seen.add(id);
    const pick = misses.includes(i) ? wrongFor(answer) : answer;

    if (how === 'click') await choice(page, pick).click();
    else await page.keyboard.press(String(kinds.indexOf(pick) + 1));

    expected = applyBump(expected, answer);
    await expect(version(page)).toContainText(`v${expected}`);
    await expect(result(page)).toContainText(pick === answer ? 'Correct.' : 'Not quite.');
    await expect(result(page)).toContainText(`This is a ${answer} release.`);
    await expect(result(page)).toContainText(plain(why));
    await expect(result(page)).toContainText(`Now v${expected}.`);
    await expect(next(page)).toBeFocused();
    await expect(next(page)).toHaveText(i === 7 ? 'See your score' : 'Next');

    if (how === 'click') await next(page).click();
    else await page.keyboard.press('Enter');
    if (i < 7) await expect(question(page)).toBeFocused();
  }
  expect(seen.size).toBe(8);
  await expect(score(page)).toHaveText(`${8 - misses.length} out of 8`);
  await expect(score(page)).toBeFocused();
  await expect(version(page)).toContainText(`v${expected}`);
}

test('the changelog links to the game', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Play: guess the version bump' }).click();
  await expect(page).toHaveURL('/play/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Guess the version bump');
  await expect(version(page)).toContainText('v1.4.2');
});

test('a round played by clicking', async ({ page }) => {
  await page.goto('/play/');
  await playRound(page, [1, 4]);
  await expect(page.getByRole('link', { name: /Semantic Versioning/ })).toHaveAttribute(
    'href',
    /will-semantic-versioning/,
  );
  await expect(
    page.locator('main').getByRole('link', { name: 'Back to the changelog' }),
  ).toHaveAttribute('href', '/');
});

test('a round played by keyboard', async ({ page }) => {
  await page.goto('/play/');
  await playRound(page, [0], 'keyboard');
});

test('the answers can be reached with Tab', async ({ page }) => {
  await page.goto('/play/');
  await page.getByRole('link', { name: 'Back to the changelog' }).focus();
  for (const kind of kinds) {
    await page.keyboard.press('Tab');
    await expect(choice(page, kind)).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(next(page)).toBeFocused();
});

test('a change is answered once, and only by a plain 1, 2 or 3', async ({ page }) => {
  await page.goto('/play/');
  const { answer } = await currentBump(page);
  await question(page).focus();
  for (const key of ['4', 'a', 'Alt+1', 'Control+2']) await page.keyboard.press(key);
  await expect(version(page)).toContainText('v1.4.2');

  await page.keyboard.press(String(kinds.indexOf(answer) + 1));
  const after = applyBump('1.4.2', answer);
  await expect(version(page)).toContainText(`v${after}`);
  for (const key of ['1', '2', '3']) await page.keyboard.press(key);
  await expect(version(page)).toContainText(`v${after}`);
  await expect(result(page)).toContainText('Correct.');
  for (const kind of kinds) await expect(choice(page, kind)).toBeDisabled();
});

test('a digit does nothing while focus is outside the game', async ({ page }) => {
  await page.goto('/play/');
  await expect(question(page)).toBeVisible();
  // Loading the page leaves focus where it was.
  await expect(page.locator('body')).toBeFocused();
  for (const key of ['1', '2', '3']) await page.keyboard.press(key);
  await page.getByRole('link', { name: 'Back to the changelog' }).focus();
  for (const key of ['1', '2', '3']) await page.keyboard.press(key);
  await expect(version(page)).toContainText('v1.4.2');
  await expect(result(page)).toBeEmpty();

  // Clicking the question is enough to get a mouse user into the game.
  await question(page).click();
  await page.keyboard.press('1');
  await expect(result(page)).not.toBeEmpty();
});

test('holding Enter on an answer does not skip its explanation', async ({ page }) => {
  await page.goto('/play/');
  await choice(page, 'major').focus();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter'); // A second "down" is a repeat.
  await expect(result(page)).not.toBeEmpty();
  await expect(page.getByText('Change 1 of 8')).toBeVisible();
});

test('a wrong answer is explained and marked without relying on colour', async ({ page }) => {
  await page.goto('/play/');
  const { answer } = await currentBump(page);
  const pick = wrongFor(answer);
  await choice(page, pick).click();
  await expect(result(page)).toHaveAttribute('role', 'status');
  await expect(result(page)).toContainText(`You picked ${pick}.`);
  await expect(choice(page, answer).locator('.check')).toBeVisible();
  await expect(choice(page, pick).locator('.cross')).toBeVisible();
  await expect(page.locator('main svg:visible')).toHaveCount(2);
});

test('the answers stay in one place through a round', async ({ page }) => {
  for (const width of [320, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/play/');
    await page.evaluate(() => document.fonts.ready);
    const places = () =>
      page.locator('[data-choice]').evaluateAll((els) =>
        els.map((el) => {
          const { x, y, width } = el.getBoundingClientRect();
          return [x, y + scrollY, width].map(Math.round);
        }),
      );
    const before = await places();
    for (let i = 0; i < 8; i++) {
      await choice(page, 'major').click();
      expect(await places(), `${width}px, answer ${i + 1}`).toEqual(before);
      await next(page).click();
      if (i < 7) expect(await places(), `${width}px, change ${i + 2}`).toEqual(before);
    }
  }
});

test('"Play again" starts over', async ({ page }) => {
  await page.goto('/play/');
  await playRound(page, []);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(version(page)).toContainText('v1.4.2');
  await expect(question(page)).toBeFocused();
  await expect(score(page)).toBeHidden();
  await playRound(page, [0, 1, 2]);
});

test('"Copy result" copies the score', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/play/');
  await playRound(page, [2, 3]);
  await page.getByRole('button', { name: 'Copy result' }).click();
  await expect(page.getByText('Copied to your clipboard.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shareText(6, 8));
});

test('the result can be selected when copying fails', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('Blocked'));
  });
  await page.goto('/play/');
  await playRound(page, []);
  await page.getByRole('button', { name: 'Copy result' }).click();
  const fallback = page.getByRole('textbox', { name: 'Your result' });
  await expect(fallback).toHaveValue(shareText(8, 8));
  await expect(fallback).toBeFocused();
  expect(await page.evaluate(() => getSelection()!.toString())).toBe(shareText(8, 8));
  await page.getByRole('button', { name: 'Play again' }).click();
  await playRound(page, [0]);
  await expect(fallback).toBeHidden();
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`the version number moves only if welcome: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/play/');
    const { answer } = await currentBump(page);
    await question(page).focus();
    await page.keyboard.press('1');
    await expect(version(page)).toContainText(`v${applyBump('1.4.2', answer)}`);
    const animations = await version(page)
      .locator('.changed')
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).animationName));
    // The digit that went up takes the colour of its release type.
    await expect(version(page).locator('.bumped')).toHaveCSS(
      'color',
      await choice(page, answer).evaluate((el) => getComputedStyle(el).borderTopColor),
    );
    expect(animations.length).toBeGreaterThan(0);
    expect(animations.every((name) => (name === 'none') === (reducedMotion === 'reduce'))).toBe(true);
  });
}

test('nothing overflows sideways at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('Blocked'));
  });
  const overflow = () =>
    page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    });
  await page.goto('/play/');
  for (let i = 0; i < 8; i++) {
    expect(await overflow()).toBeLessThanOrEqual(0);
    await choice(page, 'patch').click();
    expect(await overflow()).toBeLessThanOrEqual(0);
    await next(page).click();
  }
  await page.getByRole('button', { name: 'Copy result' }).click();
  await expect(page.getByRole('textbox')).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test('a round makes no request to another site and stores nothing', async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on('request', (request) => {
    if (!request.url().startsWith('data:')) origins.add(new URL(request.url()).origin);
  });
  await page.goto('/play/', { waitUntil: 'networkidle' });
  await playRound(page, []);
  expect([...origins]).toEqual([baseURL]);
  const stored = await page.evaluate(
    () => localStorage.length + sessionStorage.length + document.cookie.length,
  );
  expect(stored).toBe(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the page says so and links back', async ({ page }) => {
    await page.goto('/play/');
    // Text locators skip <noscript>, so this one goes by element.
    const note = page.locator('noscript p');
    await expect(note).toBeVisible();
    await expect(note).toHaveText('This game needs JavaScript.');
    await expect(page.getByRole('link', { name: 'Back to the changelog' })).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
  });
});
