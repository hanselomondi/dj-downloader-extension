import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';

import { type NativePort } from '../lib/helper';
import { type BackgroundChrome, startBackground } from './start';

type Listener = Parameters<BackgroundChrome['runtime']['onMessage']['addListener']>[0];

function fakeChrome() {
  let listener: Listener | undefined;
  const stored: Record<string, unknown> = {};
  const ports: { sent: unknown[]; emit: (message: unknown) => void; drop: () => void }[] = [];
  const connectNative = vi.fn((): NativePort => {
    const listeners: ((message: unknown) => void)[] = [];
    const dropListeners: (() => void)[] = [];
    const port = {
      sent: [] as unknown[],
      emit: (message: unknown) => {
        for (const callback of listeners) callback(message);
      },
      drop: () => {
        for (const callback of dropListeners) callback();
      },
    };
    ports.push(port);
    return {
      postMessage: (message) => port.sent.push(message),
      disconnect: vi.fn(),
      onMessage: { addListener: (callback) => listeners.push(callback) },
      onDisconnect: { addListener: (callback) => dropListeners.push(callback) },
    };
  });
  const setPanelBehavior = vi.fn(() => Promise.resolve());
  const chromeApi: BackgroundChrome = {
    runtime: {
      id: 'self',
      lastError: undefined,
      connectNative,
      onMessage: {
        addListener: (callback) => {
          listener = callback;
        },
      },
    },
    sidePanel: { setPanelBehavior },
    storage: {
      local: {
        get: (key) => Promise.resolve(key in stored ? { [key]: stored[key] } : {}),
        set: (items) => {
          Object.assign(stored, items);
          return Promise.resolve();
        },
      },
    },
  };
  const send = (message: unknown, senderId = 'self') => {
    const sendResponse = vi.fn();
    if (!listener) throw new Error('no listener');
    const keepOpen = listener(message, { id: senderId }, sendResponse);
    return { keepOpen, sendResponse };
  };
  return { chromeApi, ports, send, connectNative, setPanelBehavior, stored };
}

describe('startBackground', () => {
  it('opens the side panel from the toolbar icon', () => {
    const { chromeApi, setPanelBehavior } = fakeChrome();
    startBackground(chromeApi, new IDBFactory());
    expect(setPanelBehavior).toHaveBeenCalledWith({ openPanelOnActionClick: true });
  });

  it('answers a status request by pinging the helper', async () => {
    const { chromeApi, ports, send, connectNative } = fakeChrome();
    startBackground(chromeApi, new IDBFactory());
    const { keepOpen, sendResponse } = send({ kind: 'helperStatus' });
    expect(keepOpen).toBe(true);
    expect(connectNative).toHaveBeenCalledWith('com.cratedigger.helper');
    const [port] = ports;
    port?.emit({
      type: 'pong',
      requestId: (port.sent[0] as { requestId: string }).requestId,
      helperVersion: '0.1.0',
      protocolVersion: '1.0',
      ytDlpVersion: '2026.12.12',
      ffmpegAvailable: true,
    });
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ state: 'connected' }));
    });
  });

  it('reads lastError when the helper cannot be reached', async () => {
    const { chromeApi, ports, send } = fakeChrome();
    startBackground(chromeApi, new IDBFactory());
    const { sendResponse } = send({ kind: 'helperStatus' });
    chromeApi.runtime.lastError = { message: 'Specified native messaging host not found.' };
    ports[0]?.drop();
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({ state: 'not-installed' });
    });
  });

  it('applies crate commands once the crate is loaded, and saves the crate', async () => {
    const { chromeApi, send, stored } = fakeChrome();
    stored.crate = [];
    const { ready } = startBackground(chromeApi, new IDBFactory());
    const water = { title: 'Water', artists: ['Tyla'], featuring: [] };
    const { keepOpen, sendResponse } = send({
      kind: 'crate',
      command: { action: 'add', tracks: [water] },
    });
    expect(keepOpen).toBe(true);
    await ready;
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({ added: 1, duplicates: 0, owned: 0, similar: 0 });
    });
    await vi.waitFor(() => {
      expect(stored.crate).toEqual([expect.objectContaining({ track: water, status: 'new' })]);
    });
  });

  it('reads the settings before downloading', async () => {
    const { chromeApi, send } = fakeChrome();
    startBackground(chromeApi, new IDBFactory());
    const { sendResponse } = send({ kind: 'crate', command: { action: 'download' } });
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        queued: 0,
        problem: expect.stringContaining('Set the output folder') as unknown,
      });
    });
  });

  it('answers library commands and tells the panel when the library changes', async () => {
    const { chromeApi, send, stored } = fakeChrome();
    const { library, ready } = startBackground(chromeApi, new IDBFactory());
    await ready;
    await library.recordDownload(
      { title: 'Water', artists: ['Tyla'], featuring: [] },
      '/m/w.mp3',
      'v',
    );
    expect(stored.libraryVersion).toEqual(expect.any(Number));
    const { keepOpen, sendResponse } = send({
      kind: 'library',
      command: { action: 'query', text: '', offset: 0, limit: 10 },
    });
    expect(keepOpen).toBe(true);
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        total: 1,
        entries: [expect.objectContaining({ key: 'water|tyla' })],
      });
    });
  });

  it('scans the output folder through the helper', async () => {
    const { chromeApi, ports, send, stored } = fakeChrome();
    stored.settings = { outputDir: '/music' };
    startBackground(chromeApi, new IDBFactory());
    const { sendResponse } = send({ kind: 'library', command: { action: 'scan' } });
    await vi.waitFor(() => {
      expect(ports[0]?.sent[0]).toMatchObject({ type: 'scan', outputDir: '/music' });
    });
    const request = ports[0]?.sent[0] as { requestId: string };
    ports[0]?.emit({ type: 'scanResults', requestId: request.requestId, files: [], done: true });
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({ found: 0, added: 0, removed: 0 });
    });
  });

  it('tells the Spotify page which songs are already in the crate', async () => {
    const { chromeApi, send } = fakeChrome();
    const { crate, ready } = startBackground(chromeApi, new IDBFactory());
    await ready;
    const water = { title: 'Water', artists: ['Tyla'], featuring: [] };
    await crate.add([water]);
    const rush = { title: 'Rush', artists: ['Ayra Starr'], featuring: [] };
    const { keepOpen, sendResponse } = send({ kind: 'songStates', tracks: [water, rush] });
    expect(keepOpen).toBe(true);
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith(['in-crate', 'new']);
    });
  });

  it('reports a command that fails', async () => {
    const { chromeApi, send, stored } = fakeChrome();
    stored.settings = { outputDir: '/music' };
    const { crate, ready } = startBackground(chromeApi, new IDBFactory());
    await ready;
    vi.spyOn(crate, 'handle')
      .mockRejectedValueOnce(new Error('broken'))
      .mockRejectedValueOnce('odd');
    const first = send({ kind: 'crate', command: { action: 'clearDone' } });
    const second = send({ kind: 'crate', command: { action: 'clearDone' } });
    await vi.waitFor(() => {
      expect(first.sendResponse).toHaveBeenCalledWith({ error: 'broken' });
      expect(second.sendResponse).toHaveBeenCalledWith({ error: 'odd' });
    });
  });

  it('ignores other senders and unknown messages', () => {
    const { chromeApi, send, connectNative } = fakeChrome();
    startBackground(chromeApi, new IDBFactory());
    expect(send({ kind: 'helperStatus' }, 'other-extension').keepOpen).toBe(false);
    expect(send({ kind: 'nope' }).keepOpen).toBe(false);
    expect(connectNative).not.toHaveBeenCalled();
  });
});
