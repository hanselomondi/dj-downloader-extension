import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type CrateItem, newItem } from '../lib/crate';
import { type Candidate } from '../lib/matching';
import { type Track } from '../lib/track';
import { fakeApi } from '../test/fakeApi';
import { CratePanel } from './CratePanel';

const WATER: Track = { title: 'Water', artists: ['Tyla'], featuring: [] };
const CALM: Track = {
  title: 'Calm Down',
  artists: ['Rema', 'Selena Gomez'],
  featuring: ['Selena Gomez'],
};

function candidate(videoId: string, overrides: Partial<Candidate> = {}): Candidate {
  return {
    videoId,
    title: 'Water',
    artists: ['Tyla'],
    durationSec: 201,
    thumbnailUrl: `https://img/${videoId}.jpg`,
    album: null,
    kind: 'song',
    score: 1,
    ...overrides,
  };
}

function item(id: string, overrides: Partial<CrateItem> = {}, track: Track = WATER): CrateItem {
  return { ...newItem(id, track, 1), ...overrides };
}

const MATCHED = item('m', {
  status: 'matched',
  candidates: [
    candidate('best'),
    candidate('other', { title: 'Water (Live)', score: 0.5, kind: 'video', durationSec: null }),
  ],
  chosen: 'best',
});

function renderPanel(items: CrateItem[] | null, { helperReady = true, api = fakeApi() } = {}) {
  const onImport = vi.fn();
  render(<CratePanel items={items} api={api} helperReady={helperReady} onImport={onImport} />);
  return { api, onImport, user: userEvent.setup() };
}

function row(name: string) {
  const found = screen
    .getAllByRole('listitem')
    .find((element) => element.querySelector('.item-name')?.textContent === name);
  if (!found) throw new Error(`no row for ${name}`);
  return within(found);
}

describe('CratePanel', () => {
  it('shows that the crate is loading', () => {
    renderPanel(null);
    expect(screen.getByText('Loading your crate…')).toBeInTheDocument();
  });

  it('points an empty crate at Import', async () => {
    const { onImport, user } = renderPanel([]);
    await user.click(screen.getByRole('button', { name: 'Import songs' }));
    expect(onImport).toHaveBeenCalled();
  });

  it('counts songs and offers the next step for each group', async () => {
    const items = [
      item('n1'),
      item('n2', {}, CALM),
      MATCHED,
      item('s', { status: 'searching' }, { ...WATER, title: 'S' }),
      item('d', { status: 'done', path: '/music/D.mp3' }, { ...WATER, title: 'D' }),
    ];
    const { api, user } = renderPanel(items);
    expect(screen.getByText('5 songs, 1 in progress.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Find matches (2)' }));
    expect(api.updateCrate).toHaveBeenCalledWith({ action: 'match' });
    await user.click(screen.getByRole('button', { name: 'Download all (1)' }));
    expect(api.startDownloads).toHaveBeenCalledWith(undefined);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear finished (1)' }));
    expect(api.updateCrate).toHaveBeenCalledWith({ action: 'clearDone' });
  });

  it('disables actions with nothing to do or no helper', () => {
    renderPanel([item('d', { status: 'done' })]);
    expect(screen.getByRole('button', { name: 'Find matches' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Download all' })).toBeDisabled();
  });

  it('explains that the helper is needed', () => {
    renderPanel([item('n')], { helperReady: false });
    expect(
      screen.getByText('1 song. Connect the helper in Settings to find and download songs.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Find matches (1)' })).toBeDisabled();
  });

  it('shows why downloads could not start, and other failures', async () => {
    const api = fakeApi();
    api.startDownloads.mockResolvedValueOnce({
      queued: 0,
      problem: 'Set the output folder in Settings first.',
    });
    const { user } = renderPanel([MATCHED], { api });
    await user.click(screen.getByRole('button', { name: 'Download all (1)' }));
    expect(await screen.findByText('Set the output folder in Settings first.')).toBeInTheDocument();

    api.updateCrate.mockRejectedValueOnce(new Error('worker gone')).mockRejectedValueOnce('odd');
    await user.click(screen.getByRole('button', { name: 'Remove Water - Tyla' }));
    expect(
      await screen.findByText("Couldn't remove Water - Tyla: worker gone"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove Water - Tyla' }));
    expect(await screen.findByText("Couldn't remove Water - Tyla: odd")).toBeInTheDocument();

    api.startDownloads.mockRejectedValueOnce(new Error('helper offline'));
    await user.click(screen.getByRole('button', { name: 'Download all (1)' }));
    expect(
      await screen.findByText("Couldn't start the downloads: helper offline"),
    ).toBeInTheDocument();
  });
});

describe('downloading with uncertain matches', () => {
  const unsure = (id: string, title: string): CrateItem =>
    item(
      id,
      { status: 'matched', candidates: [candidate(`${id}-v`, { score: 0.5 })], chosen: `${id}-v` },
      { ...WATER, title },
    );
  const sure = (id: string, title: string): CrateItem =>
    item(
      id,
      { status: 'matched', candidates: [candidate(`${id}-v`)], chosen: `${id}-v` },
      { ...WATER, title },
    );

  it('asks first, and can skip the uncertain ones', async () => {
    const { api, user } = renderPanel([sure('a', 'A'), unsure('b', 'B'), sure('c', 'C')]);
    const downloadAll = screen.getByRole('button', { name: 'Download all (3)' });
    expect(downloadAll).toHaveAttribute('aria-expanded', 'false');
    await user.click(downloadAll);
    expect(downloadAll).toHaveAttribute('aria-expanded', 'true');
    const prompt = within(
      screen.getByRole('group', { name: /1 of 3 matches may be the wrong recording/ }),
    );
    expect(prompt.getByRole('button', { name: 'Download all 3' })).toHaveFocus();
    expect(api.startDownloads).not.toHaveBeenCalled();

    await user.click(prompt.getByRole('button', { name: 'Skip uncertain, download 2' }));
    expect(api.startDownloads).toHaveBeenCalledWith(['a', 'c']);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('can download everything anyway, or cancel', async () => {
    const { api, user } = renderPanel([sure('a', 'A'), unsure('b', 'B')]);
    await user.click(screen.getByRole('button', { name: 'Download all (2)' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(api.startDownloads).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Download all (2)' }));
    await user.click(screen.getByRole('button', { name: 'Download all 2' }));
    expect(api.startDownloads).toHaveBeenCalledWith(undefined);
  });

  it('offers no skip when every match is uncertain', async () => {
    const { user } = renderPanel([unsure('a', 'A'), unsure('b', 'B')]);
    await user.click(screen.getByRole('button', { name: 'Download all (2)' }));
    expect(
      screen.getByRole('group', { name: /All 2 matches may be the wrong recording/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Skip uncertain/ })).not.toBeInTheDocument();
  });

  it('words a single uncertain match', async () => {
    const { user } = renderPanel([unsure('a', 'A')]);
    await user.click(screen.getByRole('button', { name: 'Download all (1)' }));
    expect(
      screen.getByRole('group', { name: /^The match may be the wrong recording/ }),
    ).toBeInTheDocument();
  });
});

describe('CrateRow', () => {
  it('shows the match with a preview link and lets you remove the song', async () => {
    const { api, user } = renderPanel([MATCHED]);
    const r = row('Water - Tyla');
    expect(r.getByText('Ready to download.')).toBeInTheDocument();
    expect(r.getByText('· Tyla · 3:21')).toBeInTheDocument();
    expect(
      r.getByRole('link', { name: 'Listen to Water by Tyla on YouTube Music' }),
    ).toHaveAttribute('href', 'https://music.youtube.com/watch?v=best');
    await user.click(r.getByRole('button', { name: 'Remove Water - Tyla' }));
    expect(api.updateCrate).toHaveBeenCalledWith({ action: 'remove', ids: ['m'] });
  });

  it('lets you pick another match', async () => {
    const { api, user } = renderPanel([MATCHED]);
    const r = row('Water - Tyla');
    const toggle = r.getByRole('button', { name: 'Change match for Water - Tyla' });
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const picker = within(r.getByRole('group', { name: 'Matches for Water - Tyla' }));
    expect(picker.getByLabelText('Water · Tyla · 3:21')).toBeChecked();
    expect(picker.getAllByRole('link', { name: /^Listen to / })).toHaveLength(2);
    await user.click(picker.getByLabelText('Water (Live) · Tyla · video'));
    expect(api.updateCrate).toHaveBeenCalledWith({ action: 'choose', id: 'm', videoId: 'other' });
    expect(r.queryByRole('group')).not.toBeInTheDocument();

    await user.click(r.getByRole('button', { name: 'Change match for Water - Tyla' }));
    await user.click(r.getByRole('button', { name: 'Keep this match for Water - Tyla' }));
    expect(r.queryByRole('group')).not.toBeInTheDocument();
  });

  it('says when you may already have the song', () => {
    renderPanel([
      { ...MATCHED, similarTo: 'Water (Remix) - Tyla' },
      item('d', { status: 'done', similarTo: 'X - Y' }, CALM),
    ]);
    expect(screen.getByText('You may already have this: Water (Remix) - Tyla')).toBeInTheDocument();
    expect(screen.queryByText(/X - Y/)).not.toBeInTheDocument();
  });

  it('warns about an uncertain match', () => {
    renderPanel([{ ...MATCHED, chosen: 'other' }]);
    expect(
      screen.getByText('Not sure this is the right recording. Listen to check it.'),
    ).toBeInTheDocument();
  });

  it.each<[Partial<CrateItem>, string]>([
    [{ status: 'new' }, 'Not matched yet.'],
    [{ status: 'searching' }, 'Searching YouTube Music…'],
    [{ status: 'no-match' }, 'No match found on YouTube Music.'],
    [{ status: 'queued' }, 'Waiting to download…'],
    [{ status: 'failed', error: 'ffmpeg is not installed' }, 'ffmpeg is not installed'],
    [{ status: 'done', path: 'C:\\Music\\Water - Tyla.mp3' }, 'Saved: Water - Tyla.mp3'],
    [
      { status: 'done', path: '/m/Water - Tyla.mp3', skipped: true },
      'Already in your folder: Water - Tyla.mp3',
    ],
    [{ status: 'done' }, 'Saved'],
  ])('describes %j', (overrides, text) => {
    renderPanel([item('x', overrides)]);
    expect(row('Water - Tyla').getByText(text)).toBeInTheDocument();
  });

  it('shows download progress and can cancel', async () => {
    const { api, user } = renderPanel([
      { ...MATCHED, status: 'downloading', progress: { stage: 'converting', percent: 40 } },
      item('q', { status: 'downloading' }, CALM),
    ]);
    const water = row('Water - Tyla');
    expect(water.getByRole('progressbar', { name: 'Converting 40%' })).toHaveAttribute(
      'value',
      '40',
    );
    expect(water.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(water.queryByRole('button', { name: /Change match/ })).not.toBeInTheDocument();
    await user.click(water.getByRole('button', { name: 'Cancel download for Water - Tyla' }));
    expect(api.updateCrate).toHaveBeenCalledWith({ action: 'cancel', id: 'm' });
    expect(
      row('Calm Down (feat. Selena Gomez) - Rema, Selena Gomez').getByRole('progressbar', {
        name: 'Downloading 0%',
      }),
    ).toBeInTheDocument();
  });

  it('retries a failed song when the helper is ready', async () => {
    const { api, user } = renderPanel([item('f', { status: 'failed', error: 'boom' })]);
    await user.click(screen.getByRole('button', { name: 'Try again for Water - Tyla' }));
    expect(api.updateCrate).toHaveBeenCalledWith({ action: 'retry', id: 'f' });
  });

  it('cannot retry without the helper', () => {
    renderPanel([item('f', { status: 'no-match' })], { helperReady: false });
    expect(screen.getByRole('button', { name: 'Try again for Water - Tyla' })).toBeDisabled();
  });

  it('hides the match once the song is saved, and offers no picker with one candidate', () => {
    renderPanel([
      { ...MATCHED, status: 'done', path: '/m/a.mp3' },
      item(
        'one',
        {
          status: 'matched',
          candidates: [candidate('solo', { title: 'Calm Down', thumbnailUrl: null, artists: [] })],
          chosen: 'solo',
        },
        CALM,
      ),
    ]);
    expect(row('Water - Tyla').queryByRole('link')).not.toBeInTheDocument();
    const calm = row('Calm Down (feat. Selena Gomez) - Rema, Selena Gomez');
    expect(calm.queryByRole('button', { name: /Change match/ })).not.toBeInTheDocument();
    expect(calm.queryByRole('img')).not.toBeInTheDocument();
    expect(calm.getByRole('link', { name: 'Listen to Calm Down on YouTube Music' })).toBeVisible();
  });
});
