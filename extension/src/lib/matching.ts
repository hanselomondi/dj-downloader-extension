import { type SearchResult } from './protocol';
import { normalize, type Track } from './track';

export interface Candidate extends SearchResult {
  /** 0 (surely wrong) to 1 (surely right). */
  score: number;
}

/** A best match scoring at least this is used without asking. */
export const HIGH_CONFIDENCE = 0.75;

/**
 * Queries to try, best first. YouTube Music ranks `Artist Title` far above `Title Artist`
 * (which often surfaces covers), so the artist leads.
 */
export function searchQueries(track: Track): [string, string] {
  const [primary] = track.artists;
  return [`${track.artists.join(' ')} ${track.title}`, `${track.title} ${primary ?? ''}`.trim()];
}

/** Words that mark a different recording of the song. */
const VERSION_WORDS = [
  'live',
  'cover',
  'karaoke',
  'instrumental',
  'remix',
  'mix',
  'edit',
  'extended',
  'acoustic',
  'sped',
  'slowed',
  'reverb',
  'nightcore',
  '8d',
  'reaction',
  'version',
  'ringtone',
  'tribute',
  'marimba',
  'violin',
  'lofi',
];

/** Brackets that only describe the upload, like `(Official Music Video)` or `[Lyrics]`. */
const NOISE_BRACKET =
  /\s*[([][^)\]]*\b(?:official|video|audio|lyrics?|visuali[sz]er|mv|hd|hq|4k)\b[^)\]]*[)\]]/gi;
const GUEST_BRACKET = /\s*[([](?:feat\.?|ft\.?|featuring|with)\s+([^)\]]*)[)\]]/gi;

/** Score every result against the track and sort best first, dropping repeated videos. */
export function rankCandidates(track: Track, results: readonly SearchResult[]): Candidate[] {
  const seen = new Set<string>();
  const ranked: Candidate[] = [];
  for (const result of results) {
    if (seen.has(result.videoId)) continue;
    seen.add(result.videoId);
    ranked.push({ ...result, score: scoreResult(track, result) });
  }
  return ranked.sort((a, b) => b.score - a.score);
}

export function isConfident(candidate: Candidate | undefined): boolean {
  return candidate !== undefined && candidate.score >= HIGH_CONFIDENCE;
}

export function scoreResult(track: Track, result: SearchResult): number {
  const resultTitle = cleanTitle(result.title);
  const credited = normalize(`${result.artists.join(' ')} ${result.title}`);

  const score =
    0.5 * titleSimilarity(track.title, resultTitle) +
    0.4 * artistScore(track.artists, credited) +
    (result.kind === 'song' ? 0.1 : 0) +
    durationAdjustment(track.durationSec, result.durationSec) -
    versionPenalty(track.title, result.title) -
    extraGuestPenalty(track.artists, result.title);
  return Math.round(Math.min(1, Math.max(0, score)) * 100) / 100;
}

function cleanTitle(title: string): string {
  // `Song | Album | Label` style uploads: keep the part before the first bar.
  return title
    .replace(NOISE_BRACKET, '')
    .replace(GUEST_BRACKET, '')
    .replace(/ \| .*$/, '');
}

/**
 * How alike two titles are (0–1), by shared words. A video titled `Artist - Song` is
 * also compared on the part after the dash.
 */
function titleSimilarity(wanted: string, found: string): number {
  const parts = [found, ...found.split(/\s+[-–—]\s+/).slice(1)];
  return Math.max(...parts.map((part) => dice(words(wanted), words(part))));
}

/** The lead artist counts most; guests share the rest. */
function artistScore(artists: readonly string[], credited: string): number {
  const padded = ` ${credited} `;
  const present = (artist: string) => {
    const name = normalize(artist);
    return name !== '' && padded.includes(` ${name} `);
  };
  const [primary = '', ...guests] = artists;
  const guestShare = guests.length === 0 ? 0 : guests.filter(present).length / guests.length;
  if (!present(primary)) return 0.4 * guestShare;
  return 0.6 + 0.4 * (guests.length === 0 ? 1 : guestShare);
}

function durationAdjustment(wanted: number | undefined, found: number | null): number {
  if (wanted === undefined || found === null) return 0;
  const off = Math.abs(wanted - found);
  if (off <= 3) return 0.1;
  if (off <= 10) return 0.05;
  return off > 30 ? -0.2 : 0;
}

/** Penalise a live, cover, remix… version unless the wanted title asks for one. */
function versionPenalty(wanted: string, found: string): number {
  const wantedWords = new Set(words(wanted));
  const extra = words(found).filter(
    (word) => VERSION_WORDS.includes(word) && !wantedWords.has(word),
  );
  return Math.min(0.5, 0.25 * new Set(extra).size);
}

/** Penalise guests the track doesn't credit: `(feat. Justin Bieber & Tems)` is another version. */
function extraGuestPenalty(artists: readonly string[], found: string): number {
  const credited = new Set(artists.map(normalize));
  const guests = [...found.matchAll(GUEST_BRACKET)].flatMap((match) =>
    String(match[1])
      .split(/,|&|\band\b/i)
      .map(normalize),
  );
  const extra = guests.filter((guest) => guest !== '' && !credited.has(guest));
  return Math.min(0.3, 0.15 * extra.length);
}

function words(text: string): string[] {
  return normalize(text).split(' ').filter(Boolean);
}

/** Sørensen–Dice coefficient over word sets. */
function dice(a: readonly string[], b: readonly string[]): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let shared = 0;
  for (const word of setA) if (setB.has(word)) shared++;
  return (2 * shared) / (setA.size + setB.size);
}
