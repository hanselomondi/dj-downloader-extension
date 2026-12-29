import { splitFeaturing, type Track } from '../lib/track';
import { SELECTORS } from './selectors';

const DURATION = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/;

/** `3:45` → 225, `1:02:03` → 3723; null for anything else. */
export function parseDuration(text: string): number | null {
  const match = DURATION.exec(text.trim());
  if (!match) return null;
  const [, hours = '0', minutes = '0', seconds = '0'] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

/**
 * A song as Spotify shows it: `Calm Down (with Selena Gomez)` by Rema, Selena Gomez
 * becomes `Calm Down (feat. Selena Gomez) - Rema, Selena Gomez`.
 */
export function spotifyTrack(
  titleText: string,
  artistNames: readonly string[],
  durationText?: string,
): Track | null {
  const { title, featuring } = splitFeaturing(titleText.replace(/\s+/g, ' '));
  const artists = [...new Set(artistNames.map((name) => name.trim()).filter(Boolean))];
  if (title === '' || artists.length === 0) return null;
  const durationSec = durationText === undefined ? null : parseDuration(durationText);
  return durationSec === null
    ? { title, artists, featuring }
    : { title, artists, featuring, durationSec };
}

function texts(root: ParentNode, selector: string): string[] {
  return [...root.querySelectorAll(selector)].map((element) => element.textContent);
}

/** The song in a track-list row, or null if the row isn't a song (or hasn't loaded). */
export function readRow(row: Element): Track | null {
  const title = row.querySelector(SELECTORS.rowTitle)?.textContent ?? '';
  const duration = [...row.querySelectorAll('*')]
    .filter((element) => element.childElementCount === 0)
    .map((element) => element.textContent.trim())
    .findLast((text) => DURATION.test(text));
  return spotifyTrack(title, texts(row, SELECTORS.rowArtist), duration);
}

/** Where a row's button goes: the last column, next to the like button and duration. */
export function rowSlot(row: Element): Element {
  return [...row.querySelectorAll(SELECTORS.rowCell)].at(-1) ?? row;
}

/** The song playing now, and the widget showing it. */
export function readNowPlaying(page: ParentNode): { slot: Element; track: Track } | null {
  const widget = page.querySelector(SELECTORS.nowPlaying);
  if (!widget) return null;
  const title = widget.querySelector(SELECTORS.nowPlayingTitle)?.textContent ?? '';
  const duration = page.querySelector(SELECTORS.playbackDuration)?.textContent;
  const track = spotifyTrack(title, texts(widget, SELECTORS.nowPlayingArtist), duration);
  return track && { slot: widget, track };
}
