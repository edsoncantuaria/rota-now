import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { ADMIN, expectAccessible, newBusiness, openBoard, signIn, watch } from './helpers';

test('the Command Center asks for a session and old addresses still work', async ({ page }) => {
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp/);
  await page.goto('/painel.html');
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/nowhere-at-all');
  await expect(page.getByRole('heading', { name: 'No route leads here' })).toBeVisible();
});

test('registers, signs out and signs back in', async ({ page }) => {
  const clean = watch(page);
  const email = `ui-${randomBytes(4).toString('hex')}@example.com`;
  await page.goto('/register');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 8 characters.')).toBeVisible();
  await page.getByLabel('Business name').fill('Corner Express');
  await page.getByLabel('Contact name').fill('Dana Lima');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('a-long-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/app');
  await openBoard(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL('**/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong e-mail or password.');
  await expectAccessible(page);
  await signIn(page, { email, password: 'a-long-password' });
  clean();
});

test('resets the password with the single-use link from the e-mail', async ({ page }) => {
  const account = await newBusiness(page);
  await page.context().clearCookies();
  await page.goto('/forgot');
  await page.getByLabel('E-mail').fill(account.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('on its way');
  let link = '';
  await expect(async () => {
    const inbox = await (await page.request.get(`${ADMIN}/smtp-inbox`)).text();
    link =
      /\/login\?reset=[\w-]+/.exec(inbox.replaceAll('=\\r\\n', '').replaceAll('=3D', '='))?.[0] ??
      '';
    expect(link).not.toBe('');
  }).toPass();
  await page.goto(link);
  await page.getByLabel('New password').fill('brand-new-password');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page.getByRole('status')).toContainText('Password changed');
  await signIn(page, { email: account.email, password: 'brand-new-password' });
});
