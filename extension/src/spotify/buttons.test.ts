import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type AddResult } from '../lib/crate';
import { type SongState } from '../lib/messages';
import { type Track } from '../lib/track';
import { nowPlayingHtml, rowHtml, type RowOptions } from '../test/spotifyPage';
import { CrateButtons, type SpotifyApi, startSpotify } from './buttons';

const WATER = { title: 'Water', artists: ['Tyla'] };
const RUSH = { title: 'Rush', artists: ['Ayra Starr'] };
const PERU = { title: 'Peru', artists: ['Fireboy DML'] };

const ADDED: AddResult = { added: 1, duplicates: 0, owned: 0, similar: 0 };

/** States by title; anything else is new. */
function fakeApi(states: Record<string, SongState> = {}) {
  let onChange = () => {
    /* replaced by onChange */
  };
  const api = {
    songStates: vi.fn((tracks: Track[]) =>
      Promise.resolve(tracks.map((track) => states[track.title] ?? 'new')),
    ),
    add: vi.fn<SpotifyApi['add']>(() => Promise.resolve(ADDED)),
    onChange: vi.fn((callback: () => void) => {
      onChange = callback;
    }),
  } satisfies SpotifyApi;
  return {
    api,
    states,
    changed: () => {
      onChange();
    },
  };
}

function showRows(...rows: RowOptions[]) {
  document.body.innerHTML = `<main>${rows.map((row, index) => rowHtml(row, index + 1)).join('')}</main>`;
}

/** The element matching `selector` inside `root`; fails the test if there is none. */
function find(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`No ${selector}`);
  return element;
}

function rowOf(title: string): HTMLElement {
  const link = screen.getByText(title, { selector: 'a[data-testid="internal-track-link"] div' });
  const row = link.closest<HTMLElement>('[data-testid="tracklist-row"]');
  if (!row) throw new Error(`No row for ${title}`);
  return row;
}

afterEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('CrateButtons', () => {
  it('puts a button on every song and shows whether you have it', async () => {
    showRows(WATER, RUSH, PERU);
    const { api } = fakeApi({ Rush: 'in-crate', Peru: 'owned' });
    new CrateButtons(document, api).scan();

    const water = screen.getByRole('button', { name: 'Add Water - Tyla to your crate' });
    expect(water).toHaveTextContent('+ Crate');
    expect(water).toBeEnabled();
    expect(rowOf('Water').querySelector('[aria-colindex="4"]')?.firstElementChild).toBe(water);
    const rush = await screen.findByRole('button', { name: 'Rush - Ayra Starr is in your crate' });
    expect(rush).toHaveTextContent('✓ In crate');
    expect(rush).toBeDisabled();
    const peru = screen.getByRole('button', { name: 'You already have Peru - Fireboy DML' });
    expect(peru).toHaveTextContent('✓ Have it');
    expect(peru).toBeDisabled();
    expect(api.songStates).toHaveBeenCalledTimes(1);
    expect(api.songStates.mock.calls[0]?.[0]).toEqual([
      { title: 'Water', artists: ['Tyla'], featuring: [], durationSec: 200 },
      { title: 'Rush', artists: ['Ayra Starr'], featuring: [], durationSec: 200 },
      { title: 'Peru', artists: ['Fireboy DML'], featuring: [], durationSec: 200 },
    ]);
  });

  it('does not add a second button or ask twice about the same song', async () => {
    showRows(WATER);
    const { api } = fakeApi();
    const buttons = new CrateButtons(document, api);
    buttons.scan();
    buttons.scan();
    await waitFor(() => {
      expect(api.songStates).toHaveBeenCalledTimes(1);
    });
    buttons.scan();
    expect(screen.getAllByRole('button', { name: /crate/ })).toHaveLength(1);
    expect(api.songStates).toHaveBeenCalledTimes(1);
  });

  it('skips rows that are not songs yet', () => {
    showRows({ title: '', artists: ['Tyla'] });
    const { api } = fakeApi();
    new CrateButtons(document, api).scan();
    expect(screen.queryByRole('button', { name: /crate/ })).toBeNull();
    expect(api.songStates).not.toHaveBeenCalled();
  });

  it('adds a song to the crate without playing it', async () => {
    showRows(WATER);
    const { api } = fakeApi();
    const adding = Promise.withResolvers<AddResult>();
    api.add.mockReturnValueOnce(adding.promise);
    const rowClicks = vi.fn();
    rowOf('Water').addEventListener('click', rowClicks);
    rowOf('Water').addEventListener('dblclick', rowClicks);
    new CrateButtons(document, api).scan();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add Water - Tyla to your crate' }));
    expect(
      screen.getByRole('button', { name: 'Adding Water - Tyla to your crate' }),
    ).toHaveTextContent('Adding…');
    expect(api.add).toHaveBeenCalledWith(expect.objectContaining({ title: 'Water' }));
    adding.resolve(ADDED);
    expect(
      await screen.findByRole('button', { name: 'Water - Tyla is in your crate' }),
    ).toBeDisabled();
    await user.dblClick(screen.getByRole('button', { name: /Water/ }));
    expect(rowClicks).not.toHaveBeenCalled();
  });

  it('says so when the song turns out to be in your library', async () => {
    showRows(WATER);
    const { api } = fakeApi();
    api.add.mockResolvedValueOnce({ ...ADDED, added: 0, owned: 1 });
    new CrateButtons(document, api).scan();
    await userEvent.click(screen.getByRole('button', { name: 'Add Water - Tyla to your crate' }));
    expect(
      await screen.findByRole('button', { name: 'You already have Water - Tyla' }),
    ).toBeDisabled();
  });

  it('lets you try again when adding fails', async () => {
    showRows(WATER);
    const { api } = fakeApi();
    api.add.mockRejectedValueOnce(new Error('Extension context invalidated.'));
    new CrateButtons(document, api).scan();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add Water - Tyla to your crate' }));
    const retry = await screen.findByRole('button', {
      name: "Couldn't add Water - Tyla. Try again",
    });
    expect(retry).toHaveTextContent('Try again');
    await user.click(retry);
    expect(
      await screen.findByRole('button', { name: 'Water - Tyla is in your crate' }),
    ).toBeVisible();
  });

  it('shows "+ Crate" when the extension does not answer', async () => {
    showRows(RUSH);
    const { api } = fakeApi({ Rush: 'in-crate' });
    api.songStates.mockRejectedValueOnce(new Error('gone'));
    new CrateButtons(document, api).scan();
    await waitFor(() => {
      expect(api.songStates).toHaveBeenCalled();
    });
    expect(
      screen.getByRole('button', { name: 'Add Rush - Ayra Starr to your crate' }),
    ).toBeEnabled();
  });

  it('follows a row that Spotify reuses for another song', async () => {
    showRows(WATER);
    const { api } = fakeApi({ Rush: 'owned' });
    const buttons = new CrateButtons(document, api);
    buttons.scan();
    const button = screen.getByRole('button', { name: 'Add Water - Tyla to your crate' });

    const row = rowOf('Water');
    find(row, '[data-testid="internal-track-link"] div').textContent = 'Rush';
    find(row, 'a[href^="/artist/"]').textContent = 'Ayra Starr';
    buttons.scan();
    expect(await screen.findByRole('button', { name: 'You already have Rush - Ayra Starr' })).toBe(
      button,
    );
  });

  it('replaces a button left by an earlier copy of the extension', () => {
    showRows(WATER);
    const slot = find(rowOf('Water'), '[aria-colindex="4"]');
    slot.insertAdjacentHTML('afterbegin', '<button data-cratedigger>+ Crate</button>');
    const { api } = fakeApi();
    new CrateButtons(document, api).scan();
    expect(slot.querySelectorAll('button[data-cratedigger]')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Add Water - Tyla to your crate' })).toBeVisible();
  });

  it('puts a button on the song playing now', async () => {
    document.body.innerHTML = nowPlayingHtml(RUSH);
    const { api } = fakeApi({ Rush: 'owned' });
    new CrateButtons(document, api).scan();
    const button = await screen.findByRole('button', {
      name: 'You already have Rush - Ayra Starr',
    });
    expect(button.parentElement).toHaveAttribute('data-testid', 'now-playing-widget');
  });

  describe('refresh', () => {
    it('asks again about the songs on the page, keeping labels meanwhile', async () => {
      showRows(WATER, RUSH);
      const { api, states } = fakeApi({ Rush: 'in-crate' });
      const buttons = new CrateButtons(document, api);
      buttons.scan();
      await screen.findByRole('button', { name: 'Rush - Ayra Starr is in your crate' });

      rowOf('Water').closest('[role="row"]')?.remove();
      states.Rush = 'owned';
      const answer = Promise.withResolvers<SongState[]>();
      api.songStates.mockReturnValueOnce(answer.promise);
      buttons.refresh();
      expect(api.songStates).toHaveBeenLastCalledWith([expect.objectContaining({ title: 'Rush' })]);
      expect(screen.getByRole('button', { name: /Rush/ })).toHaveTextContent('✓ In crate');
      answer.resolve(['owned']);
      expect(await screen.findByRole('button', { name: /Rush/ })).toHaveTextContent('✓ Have it');

      // Water left the page, so it is asked about again when it comes back.
      document.body.insertAdjacentHTML('beforeend', rowHtml(WATER, 3));
      buttons.scan();
      expect(api.songStates).toHaveBeenLastCalledWith([
        expect.objectContaining({ title: 'Water' }),
      ]);
    });

    it('asks nothing when no songs are on the page', () => {
      const { api } = fakeApi();
      new CrateButtons(document, api).refresh();
      expect(api.songStates).not.toHaveBeenCalled();
    });
  });
});

describe('startSpotify', () => {
  it('adds buttons now and whenever Spotify changes the page, at most once per tick', async () => {
    showRows(WATER);
    const { api, changed } = fakeApi();
    const queued: (() => void)[] = [];
    const stop = startSpotify(document, api, (callback) => queued.push(callback));
    expect(screen.getByRole('button', { name: /Water/ })).toBeVisible();
    expect(document.querySelectorAll('#cratedigger-style')).toHaveLength(1);

    document.querySelector('main')?.insertAdjacentHTML('beforeend', rowHtml(RUSH, 2));
    document.querySelector('main')?.insertAdjacentHTML('beforeend', rowHtml(PERU, 3));
    await waitFor(() => {
      expect(queued).toHaveLength(1);
    });
    queued.shift()?.();
    expect(screen.getByRole('button', { name: /Rush/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /Peru/ })).toBeVisible();

    await waitFor(() => {
      expect(api.songStates).toHaveBeenCalledTimes(2);
    });
    changed();
    expect(api.songStates).toHaveBeenCalledTimes(3);

    stop();
    queued.length = 0;
    document.querySelector('main')?.insertAdjacentHTML('beforeend', '<p>later</p>');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queued).toHaveLength(0);
  });

  it('adds its styles once and waits a moment by default', async () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = '<main></main>';
      const { api } = fakeApi();
      startSpotify(document, api)();
      startSpotify(document, api);
      expect(document.querySelectorAll('#cratedigger-style')).toHaveLength(1);
      document.querySelector('main')?.insertAdjacentHTML('beforeend', rowHtml(WATER));
      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelector('button[data-cratedigger]')).toBeNull();
      await vi.advanceTimersByTimeAsync(150);
      expect(document.querySelector('button[data-cratedigger]')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
