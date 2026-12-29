import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { type BrowserContext, type Page } from '@playwright/test';

import { expect, test } from './fixtures';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(HERE, '../../docs/screenshots');
const MOCK_PAGE = path.join(HERE, 'fixtures/spotify-mock.html');

const PANEL_SIZE = { width: 400, height: 520 };
const SPOTIFY_SIZE = { width: 760, height: 520 };
const HERO_SIZE = { width: 400, height: 520 };

async function openPanel(
  context: BrowserContext,
  extensionId: string,
  viewport = PANEL_SIZE,
): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize(viewport);
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await expect(page.getByRole('button', { name: 'Helper connected' })).toBeVisible();
  return page;
}

async function openSpotify(context: BrowserContext, viewport = SPOTIFY_SIZE): Promise<Page> {
  await context.route('https://open.spotify.com/**', (route) =>
    route.fulfill({ path: MOCK_PAGE, contentType: 'text/html' }),
  );
  const page = await context.newPage();
  await page.setViewportSize(viewport);
  await page.goto('https://open.spotify.com/playlist/mock');
  // The fixture's test-only control isn't part of the Spotify page.
  await page.addStyleTag({ content: '#scroll { display: none; }' });
  return page;
}

async function setOutputFolder(page: Page, folder: string): Promise<void> {
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByLabel('Output folder').fill(folder);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

async function importSongs(page: Page, lines: string[]): Promise<void> {
  await page.getByRole('tab', { name: 'Import' }).click();
  await page.getByLabel('Song list').fill(lines.join('\n'));
  await page.getByRole('button', { name: 'Add to crate' }).click();
}

interface Frame {
  file: string;
  ms: number;
}

function createRecorder(dir: string) {
  const frames: Frame[] = [];
  return {
    frames,
    async capture(page: Page, holdMs: number): Promise<void> {
      const file = path.join(dir, `frame-${String(frames.length).padStart(4, '0')}.png`);
      await page.screenshot({ path: file });
      frames.push({ file, ms: holdMs });
    },
  };
}

/** Lay out the frames at 12 fps and encode them as a looping GIF with ffmpeg. */
function writeGif(frames: readonly Frame[], outPath: string): void {
  const fps = 12;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cratedigger-gif-'));
  try {
    let index = 0;
    for (const frame of frames) {
      const copies = Math.max(1, Math.round(frame.ms / (1000 / fps)));
      for (let copy = 0; copy < copies; copy++) {
        const name = `frame-${String(index).padStart(4, '0')}.png`;
        fs.copyFileSync(frame.file, path.join(dir, name));
        index++;
      }
    }
    const result = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-framerate',
        String(fps),
        '-i',
        path.join(dir, 'frame-%04d.png'),
        '-vf',
        'split[s0][s1];[s0]palettegen=max_colors=192:stats_mode=diff[p];[s1][p]paletteuse=dither=sierra2_4a',
        '-loop',
        '0',
        outPath,
      ],
      { encoding: 'utf8' },
    );
    if (result.error) {
      throw new Error(
        'Generating the hero GIF needs ffmpeg on PATH. Install ffmpeg and run `pnpm docs:screenshots` again.',
      );
    }
    if (result.status !== 0) {
      throw new Error(`ffmpeg couldn't build the GIF: ${result.stderr}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('generates the side panel screenshot @screenshot', async ({ context, extensionId }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const panel = await openPanel(context, extensionId);
  await setOutputFolder(panel, '~/Music/Crate');
  await importSongs(panel, [
    '# Friday',
    '- Water - Tyla',
    '- Calm Down (feat. Selena Gomez) - Rema, Selena Gomez',
  ]);
  await expect(panel.getByRole('status')).toContainText('Added 2 songs to your crate.');
  await panel.getByRole('tab', { name: 'Crate (2)' }).click();
  await panel.getByRole('button', { name: 'Find matches (2)' }).click();

  const crate = panel.getByRole('list', { name: 'Songs in your crate' });
  await expect(crate.getByText('Ready to download.')).toHaveCount(2);
  await expect(crate.getByRole('button', { name: /Change match for / })).toHaveCount(1);
  await panel.screenshot({ path: path.join(OUT_DIR, 'side-panel.png') });
});

test('generates the Spotify button screenshot @screenshot', async ({ context, extensionId }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const panel = await openPanel(context, extensionId);
  await setOutputFolder(panel, '~/Music/Crate');
  await panel.getByRole('tab', { name: 'History' }).click();
  await panel.getByRole('button', { name: 'Scan folder' }).click();
  await expect(
    panel.getByRole('list', { name: 'Songs in your library' }).getByRole('listitem'),
  ).toHaveCount(2);

  const spotify = await openSpotify(context);
  await expect(
    spotify.getByRole('button', { name: 'You already have Peru - Fireboy DML, Ed Sheeran' }),
  ).toHaveText('✓ Have it');
  await spotify.getByRole('button', { name: 'Add Water - Tyla to your crate' }).click();
  await expect(spotify.getByRole('button', { name: 'Water - Tyla is in your crate' })).toHaveText(
    '✓ In crate',
  );

  await spotify.screenshot({ path: path.join(OUT_DIR, 'spotify-button.png') });
});

test('records the hero GIF @screenshot', async ({ context, extensionId }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cratedigger-frames-'));
  try {
    const panel = await openPanel(context, extensionId, HERO_SIZE);
    await setOutputFolder(panel, '~/Music/Crate');
    await panel.getByRole('tab', { name: 'Crate' }).click();

    const spotify = await openSpotify(context, HERO_SIZE);
    const add = spotify.getByRole('button', { name: 'Add Water - Tyla to your crate' });
    await expect(add).toBeVisible();

    const recorder = createRecorder(work);
    await recorder.capture(spotify, 1200);
    await add.click();
    await expect(
      spotify.getByRole('button', { name: 'Water - Tyla is in your crate' }),
    ).toBeVisible();
    await recorder.capture(spotify, 1000);

    const water = panel.getByRole('list', { name: 'Songs in your crate' }).getByRole('listitem');
    await expect(water).toContainText('Water - Tyla');
    await recorder.capture(panel, 1000);

    await panel.getByRole('button', { name: 'Find matches (1)' }).click();
    await expect(water).toContainText('Ready to download.');
    await recorder.capture(panel, 1200);

    await panel.getByRole('button', { name: 'Download all (1)' }).click();
    for (let shot = 0; shot < 40; shot++) {
      await recorder.capture(panel, 130);
      if ((await water.textContent())?.includes('Saved: Water - Tyla.mp3') === true) break;
      await new Promise((resolve) => setTimeout(resolve, 90));
    }
    await expect(water).toContainText('Saved: Water - Tyla.mp3');
    await recorder.capture(panel, 1500);

    await panel.getByRole('tab', { name: 'History' }).click();
    await expect(panel.getByRole('list', { name: 'Songs in your library' })).toContainText(
      'Water - Tyla',
    );
    await recorder.capture(panel, 1600);

    writeGif(recorder.frames, path.join(OUT_DIR, 'hero.gif'));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});
