import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

import { DEMO_PASSWORD, demoEmail, expect, test } from './fixtures';

async function signIn(page: Page, role: 'student' | 'safety_officer') {
  await page.goto('/command/sign-in');
  await page.getByLabel('Email').fill(demoEmail(role));
  await page.getByLabel('Password', { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('a student is refused', async ({ page }) => {
  await signIn(page, 'student');
  await expect(page.getByRole('alert')).toHaveText("Those details don't match an officer account.");
});

test.describe('signed in as an officer', () => {
  test.beforeEach(async ({ page }) => {
    page.on('dialog', d => d.accept()); // confirm() before resolve/retract
    await signIn(page, 'safety_officer');
    await expect(page.getByRole('heading', { name: 'Live Ops' })).toBeVisible({ timeout: 45_000 });
  });

  test('Live Ops shows the plan and the live connection', async ({ page }) => {
    await expect(page.getByRole('img', { name: /Floor plan/ })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('LIVE', { timeout: 20_000 });
  });

  test('Live Ops 3D shows one building with its own controls', async ({ page }) => {
    await page.getByRole('button', { name: '3D', exact: true }).click();
    const bar = page.getByRole('toolbar', { name: '3D view controls' });
    await expect(bar).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.view3d canvas')).toBeVisible();
    await bar.getByRole('button', { name: 'Ground' }).click();
    await expect(bar.getByRole('button', { name: 'Ground' })).toHaveAttribute('aria-pressed', 'true');
    await bar.getByRole('button', { name: 'Top' }).click();
    await expect(bar.getByRole('button', { name: 'Top' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a new hazard report puts a badge on Reports, and opening Reports clears it', async ({ page, request }) => {
    const login = await request.post('/api/auth/login', { data: { email: demoEmail('student'), password: DEMO_PASSWORD, device_name: 'e2e' } });
    const token = (await login.json()).token as string;
    const photo = { name: 'hazard.jpg', mimeType: 'image/jpeg', buffer: readFileSync('docs/images/app-home.jpg') /* tests run from the project folder */ };
    const sent = await request.post('/api/hazard-reports', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, multipart: {
      hazard_type: 'other', building_id: 'A1', level: '1', description: 'e2e badge check', photo, taken_at: new Date().toISOString(),
    } });
    expect(sent.status()).toBe(201);

    const reports = page.getByRole('navigation', { name: 'Screens' }).getByRole('link', { name: /^Analytics/ });
    await expect(reports.locator('.badge')).toBeVisible({ timeout: 20_000 });
    await reports.click();
    await expect(reports.locator('.badge')).toHaveCount(0, { timeout: 20_000 });
  });

  test('broadcast a drill alert, see it listed, then resolve it', async ({ page }) => {
    const message = `E2E drill ${Date.now()}`;
    await page.getByRole('link', { name: 'Alerts' }).click();
    await page.getByLabel('Drill').check();
    await page.getByLabel('Message', { exact: true }).fill(message);
    await page.getByRole('button', { name: 'Broadcast' }).click();
    const row = page.getByRole('row').filter({ hasText: message });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Resolve' }).click();
    await expect(row.getByText('resolved')).toBeVisible();
  });

  test('open an SOS and send a message', async ({ page }) => {
    // The student raises an SOS from the app (bearer token), then the officer answers it.
    const login = await page.request.post('/api/auth/login', { data: { email: demoEmail('student'), password: DEMO_PASSWORD, device_name: 'e2e' } });
    const { token } = await login.json();
    const sos = await page.request.post('/api/sos', { headers: { Authorization: `Bearer ${token}` }, data: { message: 'E2E help' } });
    const { sos: { id } } = await sos.json();

    await page.goto(`/command/sos/${id}`);
    const reply = `On our way ${Date.now()}`;
    await page.getByLabel('Message').fill(reply);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText(reply)).toBeVisible();
    await page.getByRole('button', { name: 'Resolve' }).click();
    await expect(page.locator('.chat .chip')).toHaveText('resolved');
  });

  test('block a path, see it on the plan, then reopen it', async ({ page }) => {
    await page.getByRole('link', { name: 'Paths' }).click();
    await page.getByLabel('Building', { exact: true }).selectOption('A1');
    await page.getByLabel('Floor', { exact: true }).selectOption('1');
    await page.getByRole('button', { name: 'Open path, C1 to C2' }).click();
    const panel = page.getByRole('region', { name: 'Selected path' });
    await panel.getByRole('button', { name: 'Blocked' }).click();
    await expect(page.getByRole('button', { name: 'Blocked path, C1 to C2' })).toBeVisible();
    await panel.getByRole('button', { name: 'Open' }).click();
    await expect(page.getByRole('button', { name: 'Open path, C1 to C2' })).toBeVisible();
  });
});
