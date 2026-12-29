import { type AddResult, CRATE_KEY } from '../lib/crate';
import { LIBRARY_VERSION_KEY } from '../lib/library';
import { isPanelFailure, type PanelRequest, type SongState } from '../lib/messages';
import { type SpotifyApi } from './buttons';

type StorageChanges = Record<string, unknown>;

/** The part of the `chrome` namespace the Spotify content script uses. */
export interface SpotifyChrome {
  runtime: { sendMessage(message: PanelRequest): Promise<unknown> };
  storage: {
    onChanged: { addListener(callback: (changes: StorageChanges, areaName: string) => void): void };
  };
}

export function createSpotifyApi(chromeApi: SpotifyChrome): SpotifyApi {
  async function send(request: PanelRequest): Promise<unknown> {
    const response = await chromeApi.runtime.sendMessage(request);
    if (isPanelFailure(response)) throw new Error(response.error);
    return response;
  }
  return {
    songStates: async (tracks) => (await send({ kind: 'songStates', tracks })) as SongState[],
    add: async (track) =>
      (await send({ kind: 'crate', command: { action: 'add', tracks: [track] } })) as AddResult,
    onChange(onChange) {
      chromeApi.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && (CRATE_KEY in changes || LIBRARY_VERSION_KEY in changes)) {
          onChange();
        }
      });
    },
  };
}
