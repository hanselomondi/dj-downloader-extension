import { describe, expect, it } from 'vitest';

import { parseSongList } from './parser';

describe('parseSongList', () => {
  it('reads bullets, numbers, checkboxes and plain lines', () => {
    const { tracks, skipped } = parseSongList(
      [
        '# Friday set',
        '',
        '- Calm Down (feat. Selena Gomez) - Rema, Selena Gomez',
        '* [ ] Water - Tyla',
        '+ [x] Peru - Fireboy DML, Ed Sheeran',
        '1. Ojapiano - Kcee',
        '2) Essence (with Tems) - Wizkid, Tems',
        'Lonely At The Top - Asake',
        '---',
        '***',
      ].join('\r\n'),
    );
    expect(skipped).toEqual([]);
    expect(tracks.map((track) => track.title)).toEqual([
      'Calm Down',
      'Water',
      'Peru',
      'Ojapiano',
      'Essence',
      'Lonely At The Top',
    ]);
    expect(tracks[4]?.featuring).toEqual(['Tems']);
  });

  it('strips links and emphasis but keeps underscores in names', () => {
    const { tracks } = parseSongList(
      '- [Water - Tyla](https://open.spotify.com/track/x)\n- **Rush** - `Ayra Starr`\n- snake_case_song - lil_artist',
    );
    expect(tracks).toEqual([
      { title: 'Water', artists: ['Tyla'], featuring: [] },
      { title: 'Rush', artists: ['Ayra Starr'], featuring: [] },
      { title: 'snake_case_song', artists: ['lil_artist'], featuring: [] },
    ]);
  });

  it('reports lines it cannot read', () => {
    const { tracks, skipped } = parseSongList('Calm Down\n\n- Water - Tyla\n- just a note');
    expect(tracks).toHaveLength(1);
    expect(skipped).toEqual([
      { line: 1, text: 'Calm Down', reason: 'Write it as "Song - Artist".' },
      { line: 4, text: '- just a note', reason: 'Write it as "Song - Artist".' },
    ]);
  });

  it('returns nothing for an empty paste', () => {
    expect(parseSongList('  \n\n')).toEqual({ tracks: [], skipped: [] });
  });
});
