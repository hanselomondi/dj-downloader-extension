import { describe, expect, it } from 'vitest';

import {
  baseTitle,
  compareEntries,
  isSimilar,
  type LibraryEntry,
  libraryEntry,
  matchesSearch,
  toMarkdown,
} from './library';
import { type Track } from './track';

const WATER: Track = { title: 'Water', artists: ['Tyla'], featuring: [] };
const CALM: Track = {
  title: 'Calm Down',
  artists: ['Rema', 'Selena Gomez'],
  featuring: ['Selena Gomez'],
};

function entry(track: Track, addedAt = 1): LibraryEntry {
  return libraryEntry(track, { source: 'downloaded', path: null, videoId: null, addedAt });
}

describe('libraryEntry', () => {
  it('keys the entry by the track', () => {
    expect(entry(WATER)).toEqual({
      key: 'water|tyla',
      track: WATER,
      source: 'downloaded',
      path: null,
      videoId: null,
      addedAt: 1,
    });
  });
});

describe('baseTitle', () => {
  it.each([
    ['Water (Remix)', 'water'],
    ['Water [Live]', 'water'],
    ['Water - Radio Edit', 'water'],
    ['Love Nwantiti (ah ah ah) - Remix', 'love nwantiti'],
    ['(Intro)', ''],
  ])('%j → %j', (title, base) => {
    expect(baseTitle(title)).toBe(base);
  });
});

describe('isSimilar', () => {
  it('matches versions of the same song by a shared artist', () => {
    expect(
      isSimilar(WATER, { ...WATER, title: 'Water (Remix)', artists: ['Tyla', 'Travis Scott'] }),
    ).toBe(true);
    expect(
      isSimilar(CALM, { title: 'Calm Down - Sped Up', artists: ['Selena Gomez'], featuring: [] }),
    ).toBe(true);
    expect(isSimilar({ ...WATER, featuring: ['Tyla'], artists: ['DJ'] }, WATER)).toBe(true);
  });

  it('needs an artist in common', () => {
    expect(isSimilar(WATER, { ...WATER, artists: ['Beyoncé'] })).toBe(false);
    expect(isSimilar({ ...WATER, artists: ['!!!'] }, { ...WATER, artists: ['???'] })).toBe(false);
  });

  it('needs the same base title', () => {
    expect(isSimilar(WATER, { ...WATER, title: 'Waterfall' })).toBe(false);
    expect(isSimilar({ ...WATER, title: '(Intro)' }, { ...WATER, title: '(Outro)' })).toBe(false);
  });
});

describe('matchesSearch', () => {
  it('matches every word against title and artists', () => {
    expect(matchesSearch(entry(CALM), '')).toBe(true);
    expect(matchesSearch(entry(CALM), 'calm selena')).toBe(true);
    expect(matchesSearch(entry(CALM), 'SELÉNA  go')).toBe(true);
    expect(matchesSearch(entry(CALM), 'calm tyla')).toBe(false);
  });
});

describe('compareEntries', () => {
  it('puts the newest first, then sorts by name', () => {
    const sorted = [entry(WATER, 1), entry(CALM, 1), entry({ ...WATER, title: 'Zebra' }, 5)].sort(
      compareEntries,
    );
    expect(sorted.map((found) => found.track.title)).toEqual(['Zebra', 'Calm Down', 'Water']);
  });
});

describe('toMarkdown', () => {
  it('lists songs alphabetically in the DJ format', () => {
    expect(toMarkdown([entry(WATER), entry(CALM)])).toBe(
      '- Calm Down (feat. Selena Gomez) - Rema, Selena Gomez\n- Water - Tyla\n',
    );
  });

  it('is empty for no songs', () => {
    expect(toMarkdown([])).toBe('');
  });
});
