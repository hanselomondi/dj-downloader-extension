import { vi } from 'vitest';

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

/** A PanelApi backed by memory. Pass statuses to answer successive checks in order. */
export function fakeApi(
  statuses: HelperStatus[] = [CONNECTED],
  settings: Settings = { ...DEFAULT_SETTINGS },
) {
  let saved = settings;
  let calls = 0;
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
  } satisfies PanelApi;
  return api;
}
