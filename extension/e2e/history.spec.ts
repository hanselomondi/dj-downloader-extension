import fs from 'node:fs';

import { type BrowserContext, type Page } from '@playwright/test';

import { expect, test } from './fixtures';

async function openPanel(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(page.getByRole('button', { name: 'Helper connected' })).toBeVisible();
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByLabel('Output folder').fill('/tmp/crate');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  return page;
}

async function importSongs(page: Page, lines: string[]) {
  await page.getByRole('tab', { name: 'Import' }).click();
  await page.getByLabel('Song list').fill(lines.join('\n'));
  await page.getByRole('button', { name: 'Add to crate' }).click();
}

function crateSong(page: Page, name: string) {
  return page
    .getByRole('list', { name: 'Songs in your crate' })
    .getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) });
}

test('remembers downloads and skips them next time', async ({ context, extensionId }) => {
  const page = await openPanel(context, extensionId);
  await importSongs(page, ['Water - Tyla']);
  await page.getByRole('tab', { name: 'Crate (1)' }).click();
  await page.getByRole('button', { name: 'Find matches (1)' }).click();
  await page.getByRole('button', { name: 'Download all (1)' }).click();
  await expect(crateSong(page, 'Water - Tyla')).toContainText('Saved: Water - Tyla.mp3');
  await page.getByRole('button', { name: 'Clear finished (1)' }).click();

  await page.getByRole('tab', { name: 'History' }).click();
  const history = page.getByRole('list', { name: 'Songs in your library' });
  await expect(history.getByRole('listitem')).toHaveCount(1);
  await expect(history.getByRole('listitem')).toContainText('Downloaded');

  await importSongs(page, ['water - TYLA']);
  await expect(page.getByRole('status')).toContainText(
    'Skipped 1 song you already have; find it in History.',
  );

  // Download again puts it back in the crate regardless.
  await page.getByRole('tab', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Download again: Water - Tyla' }).click();
  await expect(page.getByText('Added to your crate.')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Crate (1)' })).toBeVisible();
});

test('scans the folder, flags lookalikes and exports the list', async ({
  context,
  extensionId,
}) => {
  const page = await openPanel(context, extensionId);
  await page.getByRole('tab', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Scan folder' }).click();
  await expect(page.getByText('Found 2 songs in your folder (2 new).')).toBeVisible();
  await expect(page.getByText('In your folder', { exact: true })).toHaveCount(2);

  await page.getByRole('searchbox', { name: 'Search your library' }).fill('ayra');
  await expect(page.getByText('1 song found.')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export list' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('cratedigger-library.md');
  expect(fs.readFileSync(await file.path(), 'utf8')).toBe('- Rush - Ayra Starr\n');

  await importSongs(page, ['Peru (Remix) - Fireboy DML']);
  await expect(page.getByRole('status')).toContainText(
    '1 song may be another version of one you have.',
  );
  await page.getByRole('tab', { name: 'Crate (1)' }).click();
  await expect(crateSong(page, 'Peru (Remix) - Fireboy DML')).toContainText(
    'You may already have this: Peru - Fireboy DML, Ed Sheeran',
  );
});

test('asks before downloading uncertain matches', async ({ context, extensionId }) => {
  const page = await openPanel(context, extensionId);
  await importSongs(page, ['Water - Tyla', 'Unknown Track - Mystery']);
  await page.getByRole('tab', { name: 'Crate (2)' }).click();
  await page.getByRole('button', { name: 'Find matches (2)' }).click();
  await expect(crateSong(page, 'Unknown Track - Mystery')).toContainText(
    'Not sure this is the right recording',
  );

  await page.getByRole('button', { name: 'Download all (2)' }).click();
  const prompt = page.getByRole('group', { name: /1 of 2 matches may be the wrong recording/ });
  await expect(prompt.getByRole('button', { name: 'Download all 2' })).toBeFocused();
  await prompt.getByRole('button', { name: 'Skip uncertain, download 1' }).click();

  await expect(crateSong(page, 'Water - Tyla')).toContainText('Saved: Water - Tyla.mp3');
  await expect(crateSong(page, 'Unknown Track - Mystery')).toContainText(
    'Not sure this is the right recording',
  );
});
