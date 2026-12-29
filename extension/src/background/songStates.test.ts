import { describe, expect, it } from 'vitest';

import { newItem } from '../lib/crate';
import { libraryEntry } from '../lib/library';
import { type Track } from '../lib/track';
import { songStates } from './songStates';

const water: Track = { title: 'Water', artists: ['Tyla'], featuring: [] };
const rush: Track = { title: 'Rush', artists: ['Ayra Starr'], featuring: [] };
const peru: Track = { title: 'Peru', artists: ['Fireboy DML'], featuring: [] };

describe('songStates', () => {
  it('says which songs are owned, in the crate or new', async () => {
    const owned = libraryEntry(peru, {
      source: 'scanned',
      path: 'Peru.mp3',
      videoId: null,
      addedAt: 1,
    });
    const library = {
      check: (track: Track) =>
        Promise.resolve(track === peru ? { kind: 'owned' as const, entry: owned } : null),
    };
    const crate = [newItem('1', { ...water, artists: ['TYLA'] }, 1), newItem('2', peru, 1)];
    expect(await songStates([water, rush, peru], crate, library)).toEqual([
      'in-crate',
      'new',
      'owned',
    ]);
  });

  it('treats a merely similar song as new', async () => {
    const entry = libraryEntry(water, { source: 'scanned', path: 'x', videoId: null, addedAt: 1 });
    const library = { check: () => Promise.resolve({ kind: 'similar' as const, entry }) };
    expect(await songStates([water], [], library)).toEqual(['new']);
  });
});
