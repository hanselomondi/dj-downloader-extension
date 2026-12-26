/**
 * Every part of open.spotify.com that CrateDigger reads. Spotify can change its page at
 * any time; when the "+ Crate" buttons disappear, this is the file to fix.
 *
 * Checked against playlist, album and artist pages (signed out) in December 2026.
 */
export const SELECTORS = {
  /** One song in any track list: playlists, albums, artist pages, search results. */
  row: '[data-testid="tracklist-row"]',
  /** Inside a row: the song title, a link to the track. */
  rowTitle: 'a[data-testid="internal-track-link"]',
  /** Inside a row: one link per credited artist, guests included. */
  rowArtist: 'a[href^="/artist/"]',
  /** Inside a row: its columns. The duration is in the last one. */
  rowCell: '[role="gridcell"]',
  /** The song playing now, at the bottom left (signed in only). */
  nowPlaying: '[data-testid="now-playing-widget"]',
  nowPlayingTitle: '[data-testid="context-item-link"]',
  nowPlayingArtist: '[data-testid="context-item-info-artist"]',
  /** The length of the song playing now, at the end of the progress bar. */
  playbackDuration: '[data-testid="playback-duration"]',
} as const;
