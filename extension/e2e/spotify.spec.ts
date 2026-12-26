import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { type BrowserContext, type Page } from '@playwright/test';

import { expect, test } from './fixtures';

const MOCK_PAGE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures/spotify-mock.html',
);

/** Serve the mock page at open.spotify.com, so the content script runs on it. */
async function openSpotify(context: BrowserContext): Promise<Page> {
  await context.route('https://open.spotify.com/**', (route) =>
    route.fulfill({ path: MOCK_PAGE, contentType: 'text/html' }),
  );
  const page = await context.newPage();
  await page.goto('https://open.spotify.com/playlist/mock');
  return page;
}

async function openPanel(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(page.getByRole('button', { name: 'Helper connected' })).toBeVisible();
  return page;
}

test('adds songs from Spotify and shows which ones you have', async ({ context, extensionId }) => {
  // Put Peru and Rush in the library by scanning the (fake) output folder.
  const panel = await openPanel(context, extensionId);
  await panel.getByRole('tab', { name: 'Settings' }).click();
  await panel.getByLabel('Output folder').fill('/tmp/crate');
  await panel.getByRole('button', { name: 'Save' }).click();
  await panel.getByRole('tab', { name: 'History' }).click();
  await panel.getByRole('button', { name: 'Scan folder' }).click();
  await expect(
    panel.getByRole('list', { name: 'Songs in your library' }).getByRole('listitem'),
  ).toHaveCount(2);

  const spotify = await openSpotify(context);
  await expect(
    spotify.getByRole('button', { name: 'You already have Peru - Fireboy DML, Ed Sheeran' }),
  ).toHaveText('✓ Have it');
  await expect(
    spotify.getByRole('button', { name: 'You already have Rush - Ayra Starr' }),
  ).toBeDisabled();
  await expect(
    spotify.getByRole('button', {
      name: 'Add Calm Down (feat. Selena Gomez) - Rema, Selena Gomez to your crate',
    }),
  ).toHaveText('+ Crate');

  await spotify.getByRole('button', { name: 'Add Water - Tyla to your crate' }).click();
  await expect(spotify.getByRole('button', { name: 'Water - Tyla is in your crate' })).toHaveText(
    '✓ In crate',
  );

  // The song arrives in the crate, with Spotify's duration to help matching.
  await panel.getByRole('tab', { name: 'Crate (1)' }).click();
  await expect(panel.getByText('Water - Tyla', { exact: true })).toBeVisible();

  // Removing it in the side panel frees the button on Spotify.
  await panel.getByRole('button', { name: 'Remove Water - Tyla' }).click();
  await expect(
    spotify.getByRole('button', { name: 'Add Water - Tyla to your crate' }),
  ).toBeEnabled();

  // Spotify reuses rows as you scroll; the button follows the new song.
  await spotify.getByRole('button', { name: 'Show next songs' }).click();
  await expect(
    spotify.getByRole('button', { name: 'Add Essence (feat. Tems) - Wizkid, Tems to your crate' }),
  ).toBeVisible();
  await expect(spotify.getByRole('button', { name: /Water - Tyla/ })).toHaveCount(0);
});
