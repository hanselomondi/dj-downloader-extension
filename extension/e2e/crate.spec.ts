import { type BrowserContext, type Page } from '@playwright/test';

import { expect, test } from './fixtures';

async function openPanel(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(page.getByRole('button', { name: 'Helper connected' })).toBeVisible();
  return page;
}

async function setOutputFolder(page: Page, folder: string) {
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByLabel('Output folder').fill(folder);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

async function importSongs(page: Page, lines: string[]) {
  await page.getByRole('tab', { name: 'Import' }).click();
  await page.getByLabel('Song list').fill(lines.join('\n'));
  await page.getByRole('button', { name: 'Add to crate' }).click();
}

function song(page: Page, name: string) {
  return page
    .getByRole('list', { name: 'Songs in your crate' })
    .getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) });
}

test('imports, matches and downloads a list', async ({ context, extensionId }) => {
  const page = await openPanel(context, extensionId);
  await setOutputFolder(page, '/tmp/crate');
  await importSongs(page, [
    '# Friday',
    '- Water - Tyla',
    '- [ ] Nobody Knows - Ghost',
    'not a song',
  ]);
  await expect(page.getByRole('status')).toContainText('Added 2 songs to your crate.');
  await expect(page.getByLabel('Song list')).toHaveValue('not a song');

  await page.getByRole('tab', { name: 'Crate (2)' }).click();
  await page.getByRole('button', { name: 'Find matches (2)' }).click();
  const water = song(page, 'Water - Tyla');
  await expect(water).toContainText('Ready to download.');
  await expect(
    water.getByRole('link', { name: 'Listen to Water by Tyla on YouTube Music' }),
  ).toHaveAttribute('href', 'https://music.youtube.com/watch?v=water');
  await expect(song(page, 'Nobody Knows - Ghost')).toContainText('No match found');

  await page.getByRole('button', { name: 'Download all (1)' }).click();
  await expect(water.getByRole('progressbar')).toBeVisible();
  await expect(water).toContainText('Saved: Water - Tyla.mp3');

  // The crate is kept when the panel is reopened.
  await page.reload();
  await expect(song(page, 'Water - Tyla')).toContainText('Saved: Water - Tyla.mp3');
  await page.getByRole('button', { name: 'Clear finished (1)' }).click();
  await expect(page.getByRole('tab', { name: 'Crate (1)' })).toBeVisible();
});

test('cancels a running download', async ({ context, extensionId }) => {
  const page = await openPanel(context, extensionId);
  await setOutputFolder(page, '/tmp/crate');
  await importSongs(page, ['Slow Song - Snail']);
  await page.getByRole('tab', { name: 'Crate (1)' }).click();
  await page.getByRole('button', { name: 'Find matches (1)' }).click();
  await page.getByRole('button', { name: 'Download all (1)' }).click();

  const slow = song(page, 'Slow Song - Snail');
  await expect(slow.getByRole('progressbar', { name: 'Downloading 50%' })).toBeVisible();
  await slow.getByRole('button', { name: 'Cancel' }).click();
  await expect(slow).toContainText('Ready to download.');
});

test('asks for an output folder before downloading', async ({ context, extensionId }) => {
  const page = await openPanel(context, extensionId);
  await importSongs(page, ['Water - Tyla']);
  await page.getByRole('tab', { name: 'Crate (1)' }).click();
  await page.getByRole('button', { name: 'Find matches (1)' }).click();
  await page.getByRole('button', { name: 'Download all (1)' }).click();
  await expect(page.getByText(/Set the output folder in Settings first/)).toBeVisible();
});
