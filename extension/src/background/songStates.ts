import { type CrateItem } from '../lib/crate';
import { type SongState } from '../lib/messages';
import { type Track, trackKey } from '../lib/track';
import { type LibraryService } from './libraryService';

/**
 * What each song's "+ Crate" button should say. The library wins over the crate, so a
 * song downloaded but not yet cleared from the crate shows as one you have.
 */
export async function songStates(
  tracks: readonly Track[],
  crate: readonly CrateItem[],
  library: Pick<LibraryService, 'check'>,
): Promise<SongState[]> {
  const inCrate = new Set(crate.map((item) => trackKey(item.track)));
  return Promise.all(
    tracks.map(async (track): Promise<SongState> => {
      if ((await library.check(track))?.kind === 'owned') return 'owned';
      return inCrate.has(trackKey(track)) ? 'in-crate' : 'new';
    }),
  );
}
