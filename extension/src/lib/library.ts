import { displayName, normalize, type Track, trackKey } from './track';

/** A song the DJ already has: downloaded with CrateDigger, or found in their folder. */
export interface LibraryEntry {
  /** `trackKey(track)`: one entry per song, however it's spelled. */
  key: string;
  track: Track;
  source: 'downloaded' | 'scanned';
  /** Where the file is, when known. */
  path: string | null;
  /** The YouTube video it was downloaded from. */
  videoId: string | null;
  /** When it was downloaded or first found. */
  addedAt: number;
}

/** How a track relates to the library. */
export type Ownership =
  { kind: 'owned'; entry: LibraryEntry } | { kind: 'similar'; entry: LibraryEntry };

export interface LibraryPage {
  entries: LibraryEntry[];
  /** How many entries match the search in total. */
  total: number;
}

export interface ScanSummary {
  /** Songs found in the folder. */
  found: number;
  /** Of those, songs that weren't in the library before. */
  added: number;
  /** Scanned songs no longer in the folder, so taken out of the library. */
  removed: number;
}

/** Changes and questions the side panel sends about the library. */
export type LibraryCommand =
  | { action: 'query'; text: string; offset: number; limit: number }
  | { action: 'scan' }
  | { action: 'remove'; keys: string[] }
  | { action: 'export'; text: string }
  | { action: 'redownload'; keys: string[] };

/** Storage key bumped whenever the library changes, so the side panel knows to refresh. */
export const LIBRARY_VERSION_KEY = 'libraryVersion';

export function libraryEntry(
  track: Track,
  details: Pick<LibraryEntry, 'source' | 'path' | 'videoId' | 'addedAt'>,
): LibraryEntry {
  return { key: trackKey(track), track, ...details };
}

/**
 * The title without anything in brackets or after a dash: `Water (Remix)` and
 * `Water - Radio Edit` both become `water`.
 */
export function baseTitle(title: string): string {
  return normalize(title.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s+[-–—]\s+.*$/, ''));
}

/**
 * Whether two songs are probably versions of each other: an artist in common, and the
 * same base title. Exact matches are found by `trackKey`, not here.
 */
export function isSimilar(a: Track, b: Track): boolean {
  const names = (track: Track) => [...track.artists, ...track.featuring].map(normalize);
  const others = new Set(names(b));
  if (!names(a).some((name) => name !== '' && others.has(name))) return false;
  const title = baseTitle(a.title);
  return title !== '' && title === baseTitle(b.title);
}

/** Whether an entry matches a search: every word appears in its title or artists. */
export function matchesSearch(entry: LibraryEntry, text: string): boolean {
  const haystack = ` ${normalize(displayName(entry.track))} `;
  return normalize(text)
    .split(' ')
    .every((word) => haystack.includes(word));
}

/** Newest first, then by name. */
export function compareEntries(a: LibraryEntry, b: LibraryEntry): number {
  return b.addedAt - a.addedAt || displayName(a.track).localeCompare(displayName(b.track));
}

/** A Markdown list in the DJ's format, ready to paste back into Import. */
export function toMarkdown(entries: readonly LibraryEntry[]): string {
  const lines = entries.map((entry) => displayName(entry.track)).sort((a, b) => a.localeCompare(b));
  return lines.map((line) => `- ${line}`).join('\n') + (lines.length > 0 ? '\n' : '');
}
