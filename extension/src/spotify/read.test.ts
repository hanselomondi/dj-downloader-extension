import { describe, expect, it } from 'vitest';

import { nowPlayingHtml, rowHtml } from '../test/spotifyPage';
import { parseDuration, readNowPlaying, readRow, rowSlot, spotifyTrack } from './read';

function element(html: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host;
}

describe('parseDuration', () => {
  it.each([
    ['3:45', 225],
    [' 0:07 ', 7],
    ['1:02:03', 3723],
    ['3:4', null],
    ['238,200,869', null],
    ['', null],
  ])('reads %j as %j', (text, seconds) => {
    expect(parseDuration(text)).toBe(seconds);
  });
});

describe('spotifyTrack', () => {
  it('turns Spotify guests into a feat. part and keeps every credited artist', () => {
    expect(
      spotifyTrack('Calm Down  (with Selena Gomez)', ['Rema', ' Selena Gomez', 'Rema'], '3:59'),
    ).toEqual({
      title: 'Calm Down',
      artists: ['Rema', 'Selena Gomez'],
      featuring: ['Selena Gomez'],
      durationSec: 239,
    });
  });

  it('leaves the duration out when it is missing or unreadable', () => {
    expect(spotifyTrack('Water', ['Tyla'])).toEqual({
      title: 'Water',
      artists: ['Tyla'],
      featuring: [],
    });
    expect(spotifyTrack('Water', ['Tyla'], 'soon')).not.toHaveProperty('durationSec');
  });

  it('needs a title and an artist', () => {
    expect(spotifyTrack(' ', ['Tyla'])).toBeNull();
    expect(spotifyTrack('Water', [' '])).toBeNull();
  });
});

describe('readRow', () => {
  it('reads the title, artists and duration of a track-list row', () => {
    const row = element(
      rowHtml({
        title: 'Secondhand (feat. Rema)',
        artists: ['Don Toliver', 'Rema'],
        duration: '3:46',
      }),
    );
    expect(readRow(row)).toEqual({
      title: 'Secondhand',
      artists: ['Don Toliver', 'Rema'],
      featuring: ['Rema'],
      durationSec: 226,
    });
  });

  it('skips a row that has not loaded yet', () => {
    expect(readRow(element('<div data-testid="tracklist-row-placeholder"></div>'))).toBeNull();
  });
});

describe('rowSlot', () => {
  it('is the last column', () => {
    const row = element(rowHtml({ title: 'Water', artists: ['Tyla'] }));
    expect(rowSlot(row).getAttribute('aria-colindex')).toBe('4');
  });

  it('falls back to the row itself', () => {
    const row = element('<span>odd</span>');
    expect(rowSlot(row)).toBe(row);
  });
});

describe('readNowPlaying', () => {
  it('reads the song playing now', () => {
    const page = element(
      nowPlayingHtml({ title: 'Rush', artists: ['Ayra Starr'], duration: '3:05' }),
    );
    expect(readNowPlaying(page)).toEqual({
      slot: page.querySelector('[data-testid="now-playing-widget"]'),
      track: { title: 'Rush', artists: ['Ayra Starr'], featuring: [], durationSec: 185 },
    });
  });

  it('works without a duration', () => {
    const page = element(nowPlayingHtml({ title: 'Rush', artists: ['Ayra Starr'] }));
    page.querySelector('[data-testid="playback-duration"]')?.remove();
    expect(readNowPlaying(page)?.track).not.toHaveProperty('durationSec');
  });

  it('is null when nothing plays or the widget is empty', () => {
    expect(readNowPlaying(element(''))).toBeNull();
    expect(readNowPlaying(element('<div data-testid="now-playing-widget"></div>'))).toBeNull();
  });
});
