import { vi } from 'vitest';

import { type CrateItem } from '../lib/crate';
import { compareEntries, type LibraryEntry, matchesSearch, toMarkdown } from '../lib/library';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { type HelperStatus } from '../lib/status';
import { type PanelApi } from '../ui/api';

export const CONNECTED: Extract<HelperStatus, { state: 'connected' }> = {
  state: 'connected',
  helperVersion: '0.4.0',
  protocolVersion: '1.0',
  ytDlpVersion: '2026.12.12',
  ffmpegAvailable: true,
};

interface FakeApiOptions {
  /** Answers to successive helper checks; the last one repeats. */
  statuses?: HelperStatus[];
  settings?: Settings;
  crate?: CrateItem[];
  library?: LibraryEntry[];
}

/** A PanelApi backed by memory. `emit` plays the background worker changing the crate. */
export function fakeApi({
  statuses = [CONNECTED],
  settings = { ...DEFAULT_SETTINGS },
  crate = [],
  library = [],
}: FakeApiOptions = {}) {
  let entries = [...library];
  const libraryWatchers = new Set<() => void>();
  const matching = (text: string) =>
    entries.filter((entry) => matchesSearch(entry, text)).sort(compareEntries);
  let saved = settings;
  let calls = 0;
  const watchers = new Set<(items: CrateItem[]) => void>();
  const api = {
    extensionVersion: '0.4.0',
    getHelperStatus: vi.fn(() => {
      const status = statuses[Math.min(calls++, statuses.length - 1)] ?? CONNECTED;
      return Promise.resolve(status);
    }),
    loadSettings: vi.fn(() => Promise.resolve(saved)),
    saveSettings: vi.fn((next: Settings) => {
      saved = next;
      return Promise.resolve();
    }),
    loadCrate: vi.fn(() => Promise.resolve(crate)),
    watchCrate: vi.fn((onChange: (items: CrateItem[]) => void) => {
      watchers.add(onChange);
      return () => {
        watchers.delete(onChange);
      };
    }),
    addTracks: vi.fn<PanelApi['addTracks']>((tracks) =>
      Promise.resolve({ added: tracks.length, duplicates: 0, owned: 0, similar: 0 }),
    ),
    startDownloads: vi.fn<PanelApi['startDownloads']>(() => Promise.resolve({ queued: 1 })),
    updateCrate: vi.fn<PanelApi['updateCrate']>(() => Promise.resolve()),
    queryLibrary: vi.fn<PanelApi['queryLibrary']>((text, offset, limit) => {
      const found = matching(text);
      return Promise.resolve({ entries: found.slice(offset, offset + limit), total: found.length });
    }),
    scanLibrary: vi.fn<PanelApi['scanLibrary']>(() =>
      Promise.resolve({ found: 3, added: 1, removed: 0 }),
    ),
    removeFromLibrary: vi.fn<PanelApi['removeFromLibrary']>((keys) => {
      entries = entries.filter((entry) => !keys.includes(entry.key));
      emitLibrary();
      return Promise.resolve();
    }),
    exportLibrary: vi.fn<PanelApi['exportLibrary']>((text) =>
      Promise.resolve(toMarkdown(matching(text))),
    ),
    redownload: vi.fn<PanelApi['redownload']>((keys) =>
      Promise.resolve({ added: keys.length, duplicates: 0, owned: 0, similar: 0 }),
    ),
    watchLibrary: vi.fn<PanelApi['watchLibrary']>((onChange) => {
      libraryWatchers.add(onChange);
      return () => {
        libraryWatchers.delete(onChange);
      };
    }),
  } satisfies PanelApi;
  function emitLibrary() {
    for (const watcher of libraryWatchers) watcher();
  }
  const emit = (items: CrateItem[]) => {
    for (const watcher of watchers) watcher(items);
  };
  return Object.assign(api, {
    emit,
    watcherCount: () => watchers.size,
    /** Replace the library, as the background worker would, and tell watchers. */
    setLibrary(next: LibraryEntry[]) {
      entries = next;
      emitLibrary();
    },
  });
}
