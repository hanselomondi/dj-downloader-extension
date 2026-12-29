import { type BrowserContext, type Page } from '@playwright/test';

import { expect, type HelperScenario, test } from './fixtures';

async function openSettings(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await page.getByRole('tab', { name: 'Settings' }).click();
  return page;
}

function helperCard(page: Page) {
  return page.getByRole('region', { name: 'Helper' });
}

test('shows the connected helper and its versions', async ({ context, extensionId }) => {
  const page = await openSettings(context, extensionId);
  const card = helperCard(page);
  await expect(card.getByRole('status')).toHaveText('Helper connected');
  await expect(card).toContainText('v0.0.0-fake');
  await expect(card).toContainText('2026.12.12');
});

test('keeps the download settings', async ({ context, extensionId }) => {
  const page = await openSettings(context, extensionId);
  await page.getByLabel('Output folder').fill('~/Music/Crate');
  await page.getByLabel('MP3 quality').selectOption('192');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  await page.reload();
  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.getByLabel('Output folder')).toHaveValue('~/Music/Crate');
  await expect(page.getByLabel('MP3 quality')).toHaveValue('192');
});

test.describe('without a helper', () => {
  test.use({ helper: 'missing' });

  test('says how to install it, then finds it on Check again', async ({
    context,
    extensionId,
    installHelper,
  }) => {
    const page = await openSettings(context, extensionId);
    const card = helperCard(page);
    await expect(card.getByRole('status')).toHaveText('Helper not found');
    await expect(card.getByRole('link', { name: 'Open the installation guide' })).toBeVisible();

    installHelper('ok');
    await card.getByRole('button', { name: 'Check again' }).click();
    await expect(card.getByRole('status')).toHaveText('Helper connected');
  });

  test('walks through setup on the first run', async ({ context, extensionId, installHelper }) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    const setup = page.getByRole('region', { name: 'Set up the CrateDigger helper' });
    await expect(setup).toBeVisible();
    await expect(setup.getByRole('link', { name: 'installation guide' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Settings' })).toBeVisible();

    installHelper('ok');
    await setup.getByRole('button', { name: 'Check again' }).click();
    await expect(setup).toBeHidden();
    await expect(page.getByText(/your crate is empty/i)).toBeVisible();
  });
});

const problems: [HelperScenario, string, RegExp][] = [
  ['no-ffmpeg', 'ffmpeg missing', /Install ffmpeg/],
  ['outdated', 'Helper outdated', /the helper speaks 0\.9/],
  ['crash', 'Helper error', /Native host has exited/],
];

for (const [scenario, label, detail] of problems) {
  test.describe(`helper scenario: ${scenario}`, () => {
    test.use({ helper: scenario });

    test(`shows "${label}"`, async ({ context, extensionId }) => {
      const page = await openSettings(context, extensionId);
      await expect(page.getByRole('button', { name: label })).toBeVisible();
      await expect(helperCard(page).getByRole('status')).toHaveText(label);
      await expect(helperCard(page)).toContainText(detail);
    });
  });
}
