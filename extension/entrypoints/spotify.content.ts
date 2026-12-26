// Thin Chrome glue — covered by e2e/, excluded from unit coverage (see vitest.config.ts).
import { createSpotifyApi } from '../src/spotify/api';
import { startSpotify } from '../src/spotify/buttons';

export default defineContentScript({
  matches: ['https://open.spotify.com/*'],
  main() {
    startSpotify(document, createSpotifyApi(chrome));
  },
});
