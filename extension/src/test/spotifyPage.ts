/**
 * Markup shaped like open.spotify.com's (December 2026), trimmed to what CrateDigger
 * reads. e2e/fixtures/spotify-mock.html follows the same shape.
 */
export interface RowOptions {
  title: string;
  artists: string[];
  duration?: string;
}

export function rowHtml({ title, artists, duration = '3:20' }: RowOptions, index = 1): string {
  const links = artists.map((name) => `<a href="/artist/${name}">${name}</a>`).join(', ');
  return `
<div role="row" aria-rowindex="${String(index + 1)}">
  <div data-testid="tracklist-row" role="presentation">
    <div role="gridcell" aria-colindex="1"><span>${String(index)}</span></div>
    <div role="gridcell" aria-colindex="2">
      <div>
        <a data-testid="internal-track-link" href="/track/${String(index)}"><div>${title}</div></a>
        <span><div>${links}</div></span>
      </div>
    </div>
    <div role="gridcell" aria-colindex="3"><a href="/album/1">Some Album</a></div>
    <div role="gridcell" aria-colindex="4">
      <button aria-label="Add to Liked Songs"></button>
      <div>${duration}</div>
      <button aria-label="More options"></button>
    </div>
  </div>
</div>`;
}

export function nowPlayingHtml({ title, artists, duration = '3:20' }: RowOptions): string {
  const links = artists
    .map((name) => `<a data-testid="context-item-info-artist" href="/artist/${name}">${name}</a>`)
    .join(', ');
  return `
<div data-testid="now-playing-bar">
  <div data-testid="now-playing-widget">
    <a data-testid="context-item-link" href="/album/2">${title}</a>
    <div>${links}</div>
  </div>
  <div data-testid="playback-duration">${duration}</div>
</div>`;
}
