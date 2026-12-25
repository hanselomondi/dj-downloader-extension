import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_SETTINGS } from '../lib/settings';
import { createPanelApi, type PanelChrome } from './api';

function fakeChrome(sendMessage: PanelChrome['runtime']['sendMessage']) {
  const data: Record<string, unknown> = {};
  const chromeApi: PanelChrome = {
    runtime: { getManifest: () => ({ version: '0.4.0' }), sendMessage },
    storage: {
      local: {
        get: (key) => Promise.resolve(key in data ? { [key]: data[key] } : {}),
        set: (items) => {
          Object.assign(data, items);
          return Promise.resolve();
        },
      },
    },
  };
  return chromeApi;
}

describe('createPanelApi', () => {
  it('reports the extension version', () => {
    expect(createPanelApi(fakeChrome(vi.fn())).extensionVersion).toBe('0.4.0');
  });

  it('asks the background worker for the helper status', async () => {
    const sendMessage = vi.fn(() => Promise.resolve({ state: 'not-installed' }));
    const api = createPanelApi(fakeChrome(sendMessage));
    await expect(api.getHelperStatus()).resolves.toEqual({ state: 'not-installed' });
    expect(sendMessage).toHaveBeenCalledWith({ kind: 'helperStatus' });
  });

  it('reports a background worker that does not answer', async () => {
    const api = createPanelApi(fakeChrome(() => Promise.resolve(undefined)));
    await expect(api.getHelperStatus()).resolves.toMatchObject({
      state: 'error',
      message: expect.stringContaining("background worker didn't answer") as unknown,
    });
  });

  it('reports a failed message', async () => {
    const failing = () => Promise.reject(new Error('Could not establish connection.'));
    const api = createPanelApi(fakeChrome(failing));
    await expect(api.getHelperStatus()).resolves.toEqual({
      state: 'error',
      message: 'Could not establish connection.',
    });
  });

  it('loads and saves settings in local storage', async () => {
    const api = createPanelApi(fakeChrome(vi.fn()));
    await expect(api.loadSettings()).resolves.toEqual(DEFAULT_SETTINGS);
    const settings = { outputDir: '/music', format: 'mp4' as const, bitrateKbps: 128 as const };
    await api.saveSettings(settings);
    await expect(api.loadSettings()).resolves.toEqual(settings);
  });
});
