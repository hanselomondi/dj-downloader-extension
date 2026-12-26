import { vi } from 'vitest';

import { type CrateItem } from '../lib/crate';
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
}

/** A PanelApi backed by memory. `emit` plays the background worker changing the crate. */
export function fakeApi({
  statuses = [CONNECTED],
  settings = { ...DEFAULT_SETTINGS },
  crate = [],
}: FakeApiOptions = {}) {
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
    addTracks: vi.fn((tracks: unknown[]) =>
      Promise.resolve({ added: tracks.length, duplicates: 0 }),
    ),
    startDownloads: vi.fn<PanelApi['startDownloads']>(() => Promise.resolve({ queued: 1 })),
    updateCrate: vi.fn<PanelApi['updateCrate']>(() => Promise.resolve()),
  } satisfies PanelApi;
  const emit = (items: CrateItem[]) => {
    for (const watcher of watchers) watcher(items);
  };
  return Object.assign(api, { emit, watcherCount: () => watchers.size });
}
