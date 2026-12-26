import {
  type AddResult,
  CRATE_KEY,
  type CrateCommand,
  type CrateItem,
  type DownloadStart,
  readCrate,
} from '../lib/crate';
import { isPanelFailure, type PanelRequest } from '../lib/messages';
import { loadSettings, saveSettings, type Settings, type SettingsStorage } from '../lib/settings';
import { type HelperStatus, statusFromError } from '../lib/status';
import { type Track } from '../lib/track';

/** Everything the side panel needs from the browser; tests pass a fake. */
export interface PanelApi {
  extensionVersion: string;
  getHelperStatus(): Promise<HelperStatus>;
  loadSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<void>;
  loadCrate(): Promise<CrateItem[]>;
  /** Call `onChange` whenever the crate changes. Returns a function that stops watching. */
  watchCrate(onChange: (items: CrateItem[]) => void): () => void;
  addTracks(tracks: Track[]): Promise<AddResult>;
  startDownloads(ids?: string[]): Promise<DownloadStart>;
  /** Commands with no result: remove, match, choose, cancel, retry, clearDone. */
  updateCrate(command: Exclude<CrateCommand, { action: 'add' | 'download' }>): Promise<void>;
}

type StorageChanges = Record<string, { newValue?: unknown }>;
type ChangeListener = (changes: StorageChanges, areaName: string) => void;

/** The part of the `chrome` namespace the side panel uses. */
export interface PanelChrome {
  runtime: {
    getManifest(): { version: string };
    sendMessage(message: PanelRequest): Promise<unknown>;
  };
  storage: {
    local: SettingsStorage;
    onChanged: {
      addListener(callback: ChangeListener): void;
      removeListener(callback: ChangeListener): void;
    };
  };
}

const NO_ANSWER = "The extension's background worker didn't answer. Reload the extension.";

export function createPanelApi(chromeApi: PanelChrome): PanelApi {
  const { runtime, storage } = chromeApi;

  /** Send a crate command and return its result, turning a reported failure into an error. */
  async function crate(command: CrateCommand): Promise<unknown> {
    const response = await runtime.sendMessage({ kind: 'crate', command });
    if (isPanelFailure(response)) throw new Error(response.error);
    return response;
  }

  return {
    extensionVersion: runtime.getManifest().version,
    async getHelperStatus() {
      try {
        const status = await runtime.sendMessage({ kind: 'helperStatus' });
        // undefined means no listener answered: the background worker failed to start.
        return (status ?? { state: 'error', message: NO_ANSWER }) as HelperStatus;
      } catch (error) {
        return statusFromError(error);
      }
    },
    loadSettings: () => loadSettings(storage.local),
    saveSettings: (settings) => saveSettings(storage.local, settings),
    async loadCrate() {
      return readCrate((await storage.local.get(CRATE_KEY))[CRATE_KEY]);
    },
    watchCrate(onChange) {
      const listener: ChangeListener = (changes, areaName) => {
        const change = changes[CRATE_KEY];
        if (areaName === 'local' && change) onChange(readCrate(change.newValue));
      };
      storage.onChanged.addListener(listener);
      return () => {
        storage.onChanged.removeListener(listener);
      };
    },
    addTracks: async (tracks) => (await crate({ action: 'add', tracks })) as AddResult,
    startDownloads: async (ids) =>
      (await crate(ids ? { action: 'download', ids } : { action: 'download' })) as DownloadStart,
    async updateCrate(command) {
      await crate(command);
    },
  };
}
