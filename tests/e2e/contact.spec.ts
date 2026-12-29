import { expect, test, type Page, type Route } from '@playwright/test';
import { filled } from './filled';

test.use({ baseURL: filled.url });

const endpoint = 'https://api.web3forms.com/submit';
const visitor = { name: 'A Visitor', email: 'visitor@example.com', message: 'Hello <b>there</b>' };

const send = (page: Page) => page.getByRole('button', { name: 'Send message' });
const status = (page: Page) => page.getByRole('status');

/** Answers in place of Web3Forms, so that nothing is ever sent. */
async function intercept(page: Page, handler: (route: Route) => unknown) {
  const bodies: string[] = [];
  await page.route('https://api.web3forms.com/**', async (route) => {
    if (route.request().method() === 'POST') bodies.push(route.request().postData()!);
    await handler(route);
  });
  return bodies;
}

const reply = (code: number) => (route: Route) =>
  route.fulfill({
    status: code,
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    json: { success: code === 200 },
  });

async function fillIn(page: Page) {
  await page.getByLabel('Your name').fill(visitor.name);
  await page.getByLabel('Your email').fill(visitor.email);
  await page.getByLabel('Message', { exact: true }).fill(visitor.message);
}

test('certificates and the contact form come last on the page', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'Projects',
    'Contributions',
    'Writing',
    'Certificates',
    'Contact me',
  ]);
  await expect(page.getByRole('link', { name: /Credly/ })).toHaveAttribute('href', filled.credlyUrl);
});

test('a message is sent as JSON, with sending and sent shown', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const bodies = await intercept(page, async (route) => {
    await held;
    await reply(200)(route);
  });
  await page.goto('/');
  await fillIn(page);
  await send(page).click();
  const sending = page.getByRole('button', { name: 'Sending…' });
  await expect(sending).toBeFocused();
  await expect(sending).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  release();

  await expect(status(page)).toHaveText('Message sent. Thank you for writing.');
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('');
  await expect(send(page)).toHaveAttribute('aria-disabled', 'false');
  expect(bodies.map((body) => JSON.parse(body))).toEqual([
    {
      access_key: filled.web3formsKey,
      subject: 'Message from akshayjpatil.github.io',
      botcheck: false,
      ...visitor,
    },
  ]);
});

for (const [name, handler] of [
  ['an error answer', reply(429)],
  ['a lost connection', (route: Route) => route.abort()],
] as const) {
  test(`after ${name} the message is kept and can be sent again`, async ({ page }) => {
    await intercept(page, handler);
    await page.goto('/');
    await fillIn(page);
    await send(page).click();
    await expect(status(page)).toContainText('Your message was not sent.');
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue(visitor.message);

    await page.unrouteAll();
    await intercept(page, reply(200));
    await send(page).click();
    await expect(status(page)).toContainText('Message sent.');
  });
}

test('mistakes are explained beside the field and nothing is sent', async ({ page }) => {
  const bodies = await intercept(page, reply(200));
  await page.goto('/');
  await send(page).click();
  const name = page.getByLabel('Your name');
  const email = page.getByLabel('Your email');
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAccessibleDescription('Enter your name.');

  await fillIn(page);
  await email.fill('visitor');
  await send(page).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription(/complete email address/);
  await expect(name).toHaveAccessibleDescription('');
  await email.fill(visitor.email);
  await expect(email).toHaveAttribute('aria-invalid', 'false');
  expect(bodies).toEqual([]);
});

test('people never meet the trap for bots, and a bot that ticks it is reported', async ({ page }) => {
  const bodies = await intercept(page, reply(200));
  await page.goto('/');
  const trap = page.locator('[name="botcheck"]');
  await expect(trap).toBeHidden();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await trap.evaluate((box: HTMLInputElement) => (box.checked = true));
  await fillIn(page);
  await send(page).click();
  await expect(status(page)).toContainText('Message sent.');
  expect(JSON.parse(bodies[0]).botcheck).toBe(true);
});

test('nothing is requested from another site before a message is sent', async ({ page }) => {
  const origins = new Set<string>();
  page.on('request', (request) => {
    if (!request.url().startsWith('data:')) origins.add(new URL(request.url()).origin);
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  expect([...origins]).toEqual([filled.url]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the form is posted as a plain form', async ({ page }) => {
    const bodies = await intercept(page, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Received</h1>' }),
    );
    await page.goto('/');
    await send(page).click();
    // The browser's own checks hold back an empty form.
    await expect(page).toHaveURL('/');
    await fillIn(page);
    await send(page).click();
    await expect(page).toHaveURL(endpoint);
    expect(Object.fromEntries(new URLSearchParams(bodies[0]))).toEqual({
      access_key: filled.web3formsKey,
      subject: 'Message from akshayjpatil.github.io',
      ...visitor,
    });
    expect(bodies).toHaveLength(1);
  });
});
