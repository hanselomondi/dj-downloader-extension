import { describe, expect, it, vi } from 'vitest';

import { newItem } from '../lib/crate';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { createPanelApi, type PanelChrome } from './api';

type Listener = Parameters<PanelChrome['storage']['onChanged']['addListener']>[0];

function fakeChrome(sendMessage: PanelChrome['runtime']['sendMessage'] = vi.fn()) {
  const data: Record<string, unknown> = {};
  const listeners = new Set<Listener>();
  const chromeApi: PanelChrome = {
    runtime: { getManifest: () => ({ version: '0.5.0' }), sendMessage },
    storage: {
      local: {
        get: (key) => Promise.resolve(key in data ? { [key]: data[key] } : {}),
        set: (items) => {
          Object.assign(data, items);
          return Promise.resolve();
        },
      },
      onChanged: {
        addListener: (listener) => listeners.add(listener),
        removeListener: (listener) => listeners.delete(listener),
      },
    },
  };
  const change = (changes: Record<string, { newValue?: unknown }>, area = 'local') => {
    for (const listener of listeners) listener(changes, area);
  };
  return { chromeApi, data, change, listeners };
}

describe('createPanelApi', () => {
  it('reports the extension version', () => {
    expect(createPanelApi(fakeChrome().chromeApi).extensionVersion).toBe('0.5.0');
  });

  it('asks the background worker for the helper status', async () => {
    const sendMessage = vi.fn(() => Promise.resolve({ state: 'not-installed' }));
    const api = createPanelApi(fakeChrome(sendMessage).chromeApi);
    await expect(api.getHelperStatus()).resolves.toEqual({ state: 'not-installed' });
    expect(sendMessage).toHaveBeenCalledWith({ kind: 'helperStatus' });
  });

  it('reports a background worker that does not answer', async () => {
    const api = createPanelApi(fakeChrome(() => Promise.resolve(undefined)).chromeApi);
    await expect(api.getHelperStatus()).resolves.toMatchObject({
      state: 'error',
      message: expect.stringContaining("background worker didn't answer") as unknown,
    });
  });

  it('reports a failed message', async () => {
    const failing = () => Promise.reject(new Error('Could not establish connection.'));
    const api = createPanelApi(fakeChrome(failing).chromeApi);
    await expect(api.getHelperStatus()).resolves.toEqual({
      state: 'error',
      message: 'Could not establish connection.',
    });
  });

  it('loads and saves settings in local storage', async () => {
    const api = createPanelApi(fakeChrome().chromeApi);
    await expect(api.loadSettings()).resolves.toEqual(DEFAULT_SETTINGS);
    const settings = { outputDir: '/music', format: 'mp4' as const, bitrateKbps: 128 as const };
    await api.saveSettings(settings);
    await expect(api.loadSettings()).resolves.toEqual(settings);
  });

  it('loads the crate from local storage', async () => {
    const { chromeApi, data } = fakeChrome();
    const api = createPanelApi(chromeApi);
    await expect(api.loadCrate()).resolves.toEqual([]);
    const item = newItem('a', { title: 'Water', artists: ['Tyla'], featuring: [] }, 1);
    data.crate = [item];
    await expect(api.loadCrate()).resolves.toEqual([item]);
  });

  it('watches the crate until told to stop', () => {
    const { chromeApi, change, listeners } = fakeChrome();
    const onChange = vi.fn();
    const stop = createPanelApi(chromeApi).watchCrate(onChange);
    change({ settings: { newValue: {} } });
    change({ crate: { newValue: [] } }, 'sync');
    change({ crate: {} });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([]);
    stop();
    expect(listeners.size).toBe(0);
  });

  it('sends crate commands and returns their results', async () => {
    const sendMessage = vi.fn<PanelChrome['runtime']['sendMessage']>(() =>
      Promise.resolve({ added: 2, duplicates: 0 }),
    );
    const api = createPanelApi(fakeChrome(sendMessage).chromeApi);
    const tracks = [{ title: 'Water', artists: ['Tyla'], featuring: [] }];
    await expect(api.addTracks(tracks)).resolves.toEqual({ added: 2, duplicates: 0 });
    expect(sendMessage).toHaveBeenLastCalledWith({
      kind: 'crate',
      command: { action: 'add', tracks },
    });

    sendMessage.mockResolvedValueOnce({ queued: 1 });
    await expect(api.startDownloads(['a'])).resolves.toEqual({ queued: 1 });
    expect(sendMessage).toHaveBeenLastCalledWith({
      kind: 'crate',
      command: { action: 'download', ids: ['a'] },
    });
    await api.startDownloads();
    expect(sendMessage).toHaveBeenLastCalledWith({
      kind: 'crate',
      command: { action: 'download' },
    });

    sendMessage.mockResolvedValueOnce(null);
    await expect(api.updateCrate({ action: 'clearDone' })).resolves.toBeUndefined();
  });

  it('sends library commands and returns their results', async () => {
    const sendMessage = vi.fn<PanelChrome['runtime']['sendMessage']>(() => Promise.resolve(null));
    const api = createPanelApi(fakeChrome(sendMessage).chromeApi);
    const library = (command: unknown) => ({ kind: 'library', command });

    sendMessage.mockResolvedValueOnce({ entries: [], total: 0 });
    await expect(api.queryLibrary('tyla', 50, 25)).resolves.toEqual({ entries: [], total: 0 });
    expect(sendMessage).toHaveBeenLastCalledWith(
      library({ action: 'query', text: 'tyla', offset: 50, limit: 25 }),
    );
    sendMessage.mockResolvedValueOnce({ found: 1, added: 1, removed: 0 });
    await expect(api.scanLibrary()).resolves.toEqual({ found: 1, added: 1, removed: 0 });
    await expect(api.removeFromLibrary(['k'])).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenLastCalledWith(library({ action: 'remove', keys: ['k'] }));
    sendMessage.mockResolvedValueOnce('- Water - Tyla\n');
    await expect(api.exportLibrary('')).resolves.toBe('- Water - Tyla\n');
    sendMessage.mockResolvedValueOnce({ added: 1, duplicates: 0, owned: 0, similar: 0 });
    await expect(api.redownload(['k'])).resolves.toMatchObject({ added: 1 });
    expect(sendMessage).toHaveBeenLastCalledWith(library({ action: 'redownload', keys: ['k'] }));
  });

  it('watches the library version', () => {
    const { chromeApi, change, listeners } = fakeChrome();
    const onChange = vi.fn();
    const stop = createPanelApi(chromeApi).watchLibrary(onChange);
    change({ crate: { newValue: [] } });
    change({ libraryVersion: { newValue: 7 } });
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    expect(listeners.size).toBe(0);
  });

  it('turns a reported failure into an error', async () => {
    const api = createPanelApi(fakeChrome(() => Promise.resolve({ error: 'broken' })).chromeApi);
    await expect(api.updateCrate({ action: 'match' })).rejects.toThrow('broken');
  });
});
