import { describe, expect, it, vi } from 'vitest';

import { type NativePort } from '../lib/helper';
import { type BackgroundChrome, startBackground } from './start';

type Listener = Parameters<BackgroundChrome['runtime']['onMessage']['addListener']>[0];

function fakeChrome() {
  let listener: Listener | undefined;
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
  };
  const send = (message: unknown, senderId = 'self') => {
    const sendResponse = vi.fn();
    if (!listener) throw new Error('no listener');
    const keepOpen = listener(message, { id: senderId }, sendResponse);
    return { keepOpen, sendResponse };
  };
  return { chromeApi, ports, send, connectNative, setPanelBehavior };
}

describe('startBackground', () => {
  it('opens the side panel from the toolbar icon', () => {
    const { chromeApi, setPanelBehavior } = fakeChrome();
    startBackground(chromeApi);
    expect(setPanelBehavior).toHaveBeenCalledWith({ openPanelOnActionClick: true });
  });

  it('answers a status request by pinging the helper', async () => {
    const { chromeApi, ports, send, connectNative } = fakeChrome();
    startBackground(chromeApi);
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
    startBackground(chromeApi);
    const { sendResponse } = send({ kind: 'helperStatus' });
    chromeApi.runtime.lastError = { message: 'Specified native messaging host not found.' };
    ports[0]?.drop();
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({ state: 'not-installed' });
    });
  });

  it('ignores other senders and unknown messages', () => {
    const { chromeApi, send, connectNative } = fakeChrome();
    startBackground(chromeApi);
    expect(send({ kind: 'helperStatus' }, 'other-extension').keepOpen).toBe(false);
    expect(send({ kind: 'nope' }).keepOpen).toBe(false);
    expect(connectNative).not.toHaveBeenCalled();
  });
});
