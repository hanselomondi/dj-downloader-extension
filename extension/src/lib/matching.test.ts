import { describe, expect, it } from 'vitest';

import {
  HIGH_CONFIDENCE,
  isConfident,
  rankCandidates,
  scoreResult,
  searchQueries,
} from './matching';
import { type SearchResult } from './protocol';
import { type Track } from './track';

const CALM_DOWN: Track = {
  title: 'Calm Down',
  artists: ['Rema', 'Selena Gomez'],
  featuring: ['Selena Gomez'],
};

function result(overrides: Partial<SearchResult>): SearchResult {
  return {
    videoId: 'aaaaaaaaaaa',
    title: 'Calm Down',
    artists: ['Rema', 'Selena Gomez'],
    durationSec: 240,
    thumbnailUrl: null,
    album: null,
    kind: 'song',
    ...overrides,
  };
}

describe('searchQueries', () => {
  it('puts the artists first, then tries title first', () => {
    expect(searchQueries(CALM_DOWN)).toEqual(['Rema Selena Gomez Calm Down', 'Calm Down Rema']);
  });

  it('copes with a track without artists', () => {
    expect(searchQueries({ title: 'Water', artists: [], featuring: [] })).toEqual([
      ' Water',
      'Water',
    ]);
  });
});

describe('scoreResult', () => {
  it('gives the exact song full marks', () => {
    expect(scoreResult(CALM_DOWN, result({}))).toBe(1);
  });

  it('ignores upload noise and guest brackets in the title', () => {
    const video = result({
      kind: 'video',
      title: 'Rema, Selena Gomez - Calm Down (Official Music Video) | Rave & Roses',
      artists: ['Rema'],
    });
    expect(scoreResult(CALM_DOWN, video)).toBeGreaterThanOrEqual(HIGH_CONFIDENCE);
    expect(scoreResult(CALM_DOWN, result({ title: 'Calm Down (with Selena Gomez)' }))).toBe(1);
  });

  it('counts the lead artist most', () => {
    const leadOnly = scoreResult(CALM_DOWN, result({ artists: ['Rema'] }));
    const guestOnly = scoreResult(CALM_DOWN, result({ artists: ['Selena Gomez'] }));
    expect(leadOnly).toBeGreaterThan(guestOnly);
    expect(guestOnly).toBeGreaterThan(scoreResult(CALM_DOWN, result({ artists: ['G-Eazy'] })));
  });

  it('scores a single-artist track on its artist', () => {
    const water: Track = { title: 'Water', artists: ['Tyla'], featuring: [] };
    expect(scoreResult(water, result({ title: 'Water', artists: ['Tyla'] }))).toBe(1);
    expect(scoreResult(water, result({ title: 'Water', artists: ['Beyoncé'] }))).toBe(0.6);
  });

  it('penalises other recordings unless the title asks for them', () => {
    const cover = scoreResult(CALM_DOWN, result({ title: 'Calm Down (Cover)' }));
    const liveSped = scoreResult(CALM_DOWN, result({ title: 'Calm Down (Live) [Sped Up]' }));
    expect(cover).toBeLessThan(HIGH_CONFIDENCE);
    expect(liveSped).toBeLessThan(cover);
    const remix: Track = { ...CALM_DOWN, title: 'Calm Down - Remix' };
    expect(scoreResult(remix, result({ title: 'Calm Down (Remix)' }))).toBe(1);
  });

  it('penalises guests the track does not credit', () => {
    const essence: Track = { title: 'Essence', artists: ['Wizkid', 'Tems'], featuring: ['Tems'] };
    const original = result({ title: 'Essence (feat. Tems)', artists: ['Wizkid'] });
    const bieber = result({ title: 'Essence (feat. Justin Bieber & Tems)', artists: ['Wizkid'] });
    expect(scoreResult(essence, original)).toBe(1);
    expect(scoreResult(essence, bieber)).toBeLessThan(scoreResult(essence, original));
    const crowded = result({ title: 'Essence (feat. A, B and C)', artists: ['Wizkid'] });
    expect(scoreResult(essence, crowded)).toBeLessThan(scoreResult(essence, bieber));
  });

  it('uses the duration when the track has one', () => {
    const timed: Track = { ...CALM_DOWN, durationSec: 239 };
    const withArtist = (durationSec: number | null) =>
      scoreResult(timed, result({ artists: ['Rema'], durationSec }));
    const unknown = withArtist(null);
    expect(withArtist(240)).toBeGreaterThan(withArtist(248));
    expect(withArtist(248)).toBeGreaterThan(unknown);
    expect(withArtist(260)).toBe(unknown);
    expect(withArtist(300)).toBeLessThan(unknown);
  });

  it('stays between 0 and 1', () => {
    const unrelated = result({ title: '', artists: [], kind: 'video' });
    expect(scoreResult(CALM_DOWN, unrelated)).toBe(0);
    const awful = result({ title: 'x (Live Cover Karaoke)', artists: [], kind: 'video' });
    expect(scoreResult(CALM_DOWN, awful)).toBe(0);
  });
});

describe('rankCandidates', () => {
  it('sorts best first and drops repeated videos', () => {
    const ranked = rankCandidates(CALM_DOWN, [
      result({ videoId: 'cover', title: 'Calm Down (Cover)', artists: ['Someone'] }),
      result({ videoId: 'orig' }),
      result({ videoId: 'orig', title: 'duplicate' }),
    ]);
    expect(ranked.map((candidate) => candidate.videoId)).toEqual(['orig', 'cover']);
    expect(ranked[0]?.score).toBe(1);
  });
});

describe('isConfident', () => {
  it('needs a candidate at or above the threshold', () => {
    expect(isConfident(undefined)).toBe(false);
    expect(isConfident({ ...result({}), score: HIGH_CONFIDENCE })).toBe(true);
    expect(isConfident({ ...result({}), score: HIGH_CONFIDENCE - 0.01 })).toBe(false);
  });
});
