/**
 * Songs as DJs write them: `Song (feat. Guest1, Guest2) - Artist1, Artist2`.
 * Mirrors helper/src/cratedigger_helper/filename.py; keep the two in step.
 */

export interface Track {
  title: string;
  /** Everyone credited, in order. Featured guests usually appear here too. */
  artists: string[];
  /** Guests shown as `(feat. …)` after the title. */
  featuring: string[];
  /** Known when the song came from Spotify; helps pick the right match. */
  durationSec?: number;
}

const ARTIST_SEPARATOR = ', ';
const TITLE_ARTIST_SEPARATOR = /\s+[-–—]\s+/g;
/** `(feat. X)`, `(ft. X)`, `(featuring X)` and Spotify's `(with X)`, in round or square brackets. */
const FEAT_PATTERN = /\s*[([](?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]/i;

/** `Song (feat. Guest) - Artist1, Artist2`: the file name, before the helper makes it safe. */
export function displayName(track: Track): string {
  const title = tagTitle(track);
  return track.artists.length === 0 ? title : `${title} - ${track.artists.join(ARTIST_SEPARATOR)}`;
}

/** The title including any `(feat. …)` part. */
export function tagTitle(track: Track): string {
  return track.featuring.length === 0
    ? track.title
    : `${track.title} (feat. ${track.featuring.join(ARTIST_SEPARATOR)})`;
}

/** Split `A, B` artist lists on commas. `&` is left alone: it's often part of a name. */
export function splitNames(value: string): string[] {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');
}

/**
 * Parse `Song (feat. X) - Artist1, Artist2`. Titles may contain ` - ` themselves
 * (`Song - Radio Edit`), so the artists come after the last separator. Returns null
 * when there is no artist.
 */
export function parseTrackName(name: string): Track | null {
  const text = name.trim().replace(/\s+/g, ' ');
  let last: RegExpExecArray | null = null;
  for (const match of text.matchAll(TITLE_ARTIST_SEPARATOR)) last = match;
  if (last === null) return null;
  const artists = splitNames(text.slice(last.index + last[0].length));
  const { title, featuring } = splitFeaturing(text.slice(0, last.index));
  if (title === '' || artists.length === 0) return null;
  return { title, artists, featuring };
}

/** Take the `(feat. X, Y)` part out of a title: `Song (feat. X) [Live]` → `Song [Live]`, [X]. */
export function splitFeaturing(text: string): { title: string; featuring: string[] } {
  const feat = FEAT_PATTERN.exec(text);
  if (!feat) return { title: text.trim(), featuring: [] };
  return {
    title: (text.slice(0, feat.index) + text.slice(feat.index + feat[0].length)).trim(),
    featuring: splitNames(String(feat[1])),
  };
}

/**
 * A key that is equal for the same song written slightly differently: case, accents,
 * punctuation, artist order and `(feat. …)` don't matter.
 */
export function trackKey(track: Track): string {
  const artists = track.artists.map(normalize).filter(Boolean).sort();
  return `${normalize(track.title)}|${artists.join(',')}`;
}

/** Lowercase, strip accents, apostrophes and punctuation, collapse spaces. */
export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’`´]/g, '') // "Don't" and "Dont" are the same word
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
