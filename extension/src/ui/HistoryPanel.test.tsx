import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type LibraryEntry, libraryEntry } from '../lib/library';
import { type Track } from '../lib/track';
import { fakeApi } from '../test/fakeApi';
import { formatDate } from './format';
import { HistoryPanel, PAGE_SIZE } from './HistoryPanel';
import * as files from './saveTextFile';

const WATER: Track = { title: 'Water', artists: ['Tyla'], featuring: [] };
const PERU: Track = { title: 'Peru', artists: ['Fireboy DML', 'Ed Sheeran'], featuring: [] };

const downloaded = (track: Track, addedAt = 2) =>
  libraryEntry(track, { source: 'downloaded', path: '/m/x.mp3', videoId: 'v', addedAt });
const scanned = (track: Track) =>
  libraryEntry(track, { source: 'scanned', path: null, videoId: null, addedAt: 1 });

function renderPanel(library: LibraryEntry[], helperReady = true) {
  const api = fakeApi({ library });
  render(<HistoryPanel api={api} helperReady={helperReady} />);
  return { api, user: userEvent.setup() };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('HistoryPanel', () => {
  it('lists the library, newest first, with where each song came from', async () => {
    renderPanel([scanned(PERU), downloaded(WATER, Date.UTC(2026, 11, 26))]);
    expect(screen.getByText('Loading your library…')).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Songs in your library' });
    const rows = within(list).getAllByRole('listitem');
    const [first, second] = rows.map((row) => within(row));
    expect(first?.getByText('Water - Tyla')).toBeInTheDocument();
    expect(first?.getByText(`Downloaded ${formatDate(Date.UTC(2026, 11, 26))}`)).toHaveAttribute(
      'title',
      '/m/x.mp3',
    );
    expect(second?.getByText('Peru - Fireboy DML, Ed Sheeran')).toBeInTheDocument();
    expect(second?.getByText('In your folder')).not.toHaveAttribute('title');
    expect(screen.getByText('2 songs in your library.')).toBeInTheDocument();
  });

  it('explains an empty library', async () => {
    renderPanel([]);
    expect(await screen.findByText(/Nothing here yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export list' })).toBeDisabled();
  });

  it('searches', async () => {
    const { user } = renderPanel([scanned(PERU), downloaded(WATER)]);
    const search = await screen.findByRole('searchbox', { name: 'Search your library' });
    await user.type(search, 'sheeran');
    expect(await screen.findByText('1 song found.')).toBeInTheDocument();
    await user.type(search, 'zzz');
    expect(await screen.findByText('No songs match “sheeranzzz”.')).toBeInTheDocument();
  });

  it('shows more on request', async () => {
    const many = Array.from({ length: PAGE_SIZE + 5 }, (_, index) =>
      scanned({ ...WATER, title: `Song ${String(index)}` }),
    );
    const { user } = renderPanel(many);
    const list = await screen.findByRole('list', { name: 'Songs in your library' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(PAGE_SIZE);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await within(list).findAllByRole('listitem')).toHaveLength(PAGE_SIZE + 5);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('scans the folder and reports what it found', async () => {
    const { api, user } = renderPanel([]);
    const scan = await screen.findByRole('button', { name: 'Scan folder' });
    await user.click(scan);
    expect(await screen.findByText('Found 3 songs in your folder (1 new).')).toBeInTheDocument();

    api.scanLibrary.mockResolvedValueOnce({ found: 1, added: 0, removed: 2 });
    await user.click(scan);
    expect(
      await screen.findByText('Found 1 song in your folder (0 new, 2 no longer there).'),
    ).toBeInTheDocument();

    api.scanLibrary.mockRejectedValueOnce(new Error('Set the output folder in Settings first.'));
    await user.click(scan);
    expect(
      await screen.findByText(
        "Couldn't scan your folder: Set the output folder in Settings first.",
      ),
    ).toHaveClass('error');
  });

  it('shows that a scan is running', async () => {
    const { api, user } = renderPanel([]);
    let finish: () => void = () => undefined;
    api.scanLibrary.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => {
          resolve({ found: 0, added: 0, removed: 0 });
        };
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Scan folder' }));
    expect(screen.getByRole('button', { name: 'Scanning…' })).toBeDisabled();
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'Scan folder' })).toBeEnabled();
  });

  it('needs the helper to scan', async () => {
    renderPanel([], false);
    expect(await screen.findByRole('button', { name: 'Scan folder' })).toBeDisabled();
  });

  it('exports the songs shown as Markdown', async () => {
    const save = vi.spyOn(files, 'saveTextFile').mockImplementation(() => undefined);
    const { user } = renderPanel([scanned(PERU), downloaded(WATER)]);
    await user.type(await screen.findByRole('searchbox'), 'tyla');
    await screen.findByText('1 song found.');
    await user.click(screen.getByRole('button', { name: 'Export list' }));
    expect(save).toHaveBeenCalledWith('cratedigger-library.md', '- Water - Tyla\n');
    expect(screen.getByText('Saved the list as cratedigger-library.md.')).toBeInTheDocument();
  });

  it('downloads a song again', async () => {
    const { api, user } = renderPanel([downloaded(WATER)]);
    await user.click(await screen.findByRole('button', { name: 'Download again: Water - Tyla' }));
    expect(api.redownload).toHaveBeenCalledWith(['water|tyla']);
    expect(await screen.findByText('Added to your crate.')).toBeInTheDocument();

    api.redownload.mockResolvedValueOnce({ added: 0, duplicates: 1, owned: 0, similar: 0 });
    await user.click(screen.getByRole('button', { name: 'Download again: Water - Tyla' }));
    expect(await screen.findByText("It's already in your crate.")).toBeInTheDocument();

    api.redownload.mockRejectedValueOnce(new Error('worker gone'));
    await user.click(screen.getByRole('button', { name: 'Download again: Water - Tyla' }));
    expect(await screen.findByText("Couldn't add the song to your crate: worker gone")).toHaveClass(
      'error',
    );
  });

  it('removes a song from the history and refreshes', async () => {
    const { user } = renderPanel([downloaded(WATER), scanned(PERU)]);
    await user.click(
      await screen.findByRole('button', { name: 'Remove Water - Tyla from history' }),
    );
    expect(await screen.findByText('Removed Water - Tyla from your history.')).toBeInTheDocument();
    expect(await screen.findByText('1 song in your library.')).toBeInTheDocument();
  });

  it('refreshes when the library changes elsewhere', async () => {
    const api = fakeApi();
    render(<HistoryPanel api={api} helperReady />);
    await screen.findByText(/Nothing here yet/);
    act(() => {
      api.setLibrary([downloaded(WATER)]);
    });
    expect(await screen.findByText('1 song in your library.')).toBeInTheDocument();
  });

  it('reports a library that cannot load, and ignores answers after closing', async () => {
    const api = fakeApi();
    api.queryLibrary.mockRejectedValueOnce(new Error('worker gone')).mockRejectedValueOnce('odd');
    const { unmount } = render(<HistoryPanel api={api} helperReady />);
    expect(await screen.findByText("Couldn't load your library: worker gone")).toBeInTheDocument();
    act(() => {
      api.setLibrary([]);
    });
    expect(await screen.findByText("Couldn't load your library: odd")).toBeInTheDocument();
    act(() => {
      api.setLibrary([]);
    });
    unmount();
    await Promise.resolve();
  });

  it('ignores a failure that arrives after closing', async () => {
    const api = fakeApi();
    let fail: (error: Error) => void = () => undefined;
    api.queryLibrary.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    const { unmount } = render(<HistoryPanel api={api} helperReady />);
    unmount();
    fail(new Error('late'));
    await Promise.resolve();
  });
});
