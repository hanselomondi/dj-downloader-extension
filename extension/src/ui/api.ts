import {
  type AddResult,
  CRATE_KEY,
  type CrateCommand,
  type CrateItem,
  type DownloadStart,
  readCrate,
} from '../lib/crate';
import {
  LIBRARY_VERSION_KEY,
  type LibraryCommand,
  type LibraryPage,
  type ScanSummary,
} from '../lib/library';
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
  queryLibrary(text: string, offset: number, limit: number): Promise<LibraryPage>;
  scanLibrary(): Promise<ScanSummary>;
  removeFromLibrary(keys: string[]): Promise<void>;
  /** The matching songs as a Markdown list. */
  exportLibrary(text: string): Promise<string>;
  /** Put songs from the library back in the crate, to download them again. */
  redownload(keys: string[]): Promise<AddResult>;
  /** Call `onChange` whenever the library changes. Returns a function that stops watching. */
  watchLibrary(onChange: () => void): () => void;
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

const NO_ANSWER =
  "CrateDigger's background worker didn't answer. Reload the extension in chrome://extensions and try again.";

export function createPanelApi(chromeApi: PanelChrome): PanelApi {
  const { runtime, storage } = chromeApi;

  /** Send a request and return its result, turning a reported failure into an error. */
  async function send(request: PanelRequest): Promise<unknown> {
    const response = await runtime.sendMessage(request);
    if (isPanelFailure(response)) throw new Error(response.error);
    return response;
  }
  const crate = (command: CrateCommand) => send({ kind: 'crate', command });
  const library = (command: LibraryCommand) => send({ kind: 'library', command });

  /** Watch one storage key in the local area. */
  function watch(key: string, onChange: (value: unknown) => void): () => void {
    const listener: ChangeListener = (changes, areaName) => {
      const change = changes[key];
      if (areaName === 'local' && change) onChange(change.newValue);
    };
    storage.onChanged.addListener(listener);
    return () => {
      storage.onChanged.removeListener(listener);
    };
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
    watchCrate: (onChange) =>
      watch(CRATE_KEY, (value) => {
        onChange(readCrate(value));
      }),
    addTracks: async (tracks) => (await crate({ action: 'add', tracks })) as AddResult,
    startDownloads: async (ids) =>
      (await crate(ids ? { action: 'download', ids } : { action: 'download' })) as DownloadStart,
    async updateCrate(command) {
      await crate(command);
    },
    queryLibrary: async (text, offset, limit) =>
      (await library({ action: 'query', text, offset, limit })) as LibraryPage,
    scanLibrary: async () => (await library({ action: 'scan' })) as ScanSummary,
    async removeFromLibrary(keys) {
      await library({ action: 'remove', keys });
    },
    exportLibrary: async (text) => (await library({ action: 'export', text })) as string,
    redownload: async (keys) => (await library({ action: 'redownload', keys })) as AddResult,
    watchLibrary: (onChange) =>
      watch(LIBRARY_VERSION_KEY, () => {
        onChange();
      }),
  };
}
