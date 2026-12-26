import { describe, expect, it } from 'vitest';

import {
  displayName,
  normalize,
  parseTrackName,
  splitFeaturing,
  splitNames,
  tagTitle,
  trackKey,
} from './track';

describe('parseTrackName', () => {
  it('reads title, guests and artists', () => {
    expect(parseTrackName('Calm Down (feat. Selena Gomez) - Rema, Selena Gomez')).toEqual({
      title: 'Calm Down',
      artists: ['Rema', 'Selena Gomez'],
      featuring: ['Selena Gomez'],
    });
  });

  it.each([
    'Calm Down (with Selena Gomez) - Rema, Selena Gomez',
    'Calm Down (ft. Selena Gomez) - Rema, Selena Gomez',
    'Calm Down [featuring Selena Gomez] - Rema, Selena Gomez',
    'Calm Down (FEAT Selena Gomez) – Rema, Selena Gomez',
    '  Calm  Down (feat. Selena Gomez)  —  Rema,Selena Gomez ',
  ])('understands %j', (name) => {
    expect(parseTrackName(name)).toEqual({
      title: 'Calm Down',
      artists: ['Rema', 'Selena Gomez'],
      featuring: ['Selena Gomez'],
    });
  });

  it('keeps remixes and dashes that belong to the title', () => {
    expect(parseTrackName('Love Nwantiti - Remix (ah ah ah) - CKay, Joeboy')).toEqual({
      title: 'Love Nwantiti - Remix (ah ah ah)',
      artists: ['CKay', 'Joeboy'],
      featuring: [],
    });
  });

  it('keeps "&" inside a name', () => {
    expect(parseTrackName('The Boxer - Simon & Garfunkel')?.artists).toEqual(['Simon & Garfunkel']);
  });

  it('does not split hyphenated words', () => {
    expect(parseTrackName('Jay-Z Song')).toBeNull();
  });

  it.each(['Calm Down', ' - Rema', 'Calm Down - ', 'Calm Down - , ', '(feat. X) - Rema'])(
    'refuses %j',
    (name) => {
      expect(parseTrackName(name)).toBeNull();
    },
  );
});

describe('displayName and tagTitle', () => {
  it('write the canonical form', () => {
    const track = {
      title: 'Calm Down',
      artists: ['Rema', 'Selena Gomez'],
      featuring: ['Selena Gomez'],
    };
    expect(displayName(track)).toBe('Calm Down (feat. Selena Gomez) - Rema, Selena Gomez');
    expect(tagTitle(track)).toBe('Calm Down (feat. Selena Gomez)');
  });

  it('leave out what is missing', () => {
    expect(displayName({ title: 'Water', artists: ['Tyla'], featuring: [] })).toBe('Water - Tyla');
    expect(displayName({ title: 'Water', artists: [], featuring: [] })).toBe('Water');
  });

  it('round-trips through parseTrackName', () => {
    const name = 'Essence (feat. Tems, Justin Bieber) - Wizkid, Tems, Justin Bieber';
    const track = parseTrackName(name);
    expect(track && displayName(track)).toBe(name);
  });
});

describe('splitNames', () => {
  it('splits on commas and drops blanks', () => {
    expect(splitNames(' A , B & C,, ')).toEqual(['A', 'B & C']);
  });
});

describe('trackKey and normalize', () => {
  it('ignore case, accents, punctuation, artist order and guests', () => {
    const a = { title: 'Beyoncé’s Song!', artists: ['B', 'A'], featuring: ['X'] };
    const b = { title: 'beyonces song', artists: ['a', 'b'], featuring: [] };
    expect(trackKey(a)).toBe(trackKey(b));
  });

  it('tell different songs apart', () => {
    const a = { title: 'Water', artists: ['Tyla'], featuring: [] };
    expect(trackKey(a)).not.toBe(trackKey({ ...a, artists: ['Beyoncé'] }));
  });

  it('spells out "&"', () => {
    expect(normalize('  Simon & Garfunkel ')).toBe('simon and garfunkel');
  });
});

describe('splitFeaturing', () => {
  it('takes the guests out of a title and keeps other brackets', () => {
    expect(
      splitFeaturing('Flower In A Hurricane (feat. Tame Impala, SZA) [From GTAVI: Original Score]'),
    ).toEqual({
      title: 'Flower In A Hurricane [From GTAVI: Original Score]',
      featuring: ['Tame Impala', 'SZA'],
    });
  });

  it('leaves a title without guests alone', () => {
    expect(splitFeaturing(' Water ')).toEqual({ title: 'Water', featuring: [] });
  });
});
