import { describe, expect, it, vi } from 'vitest';

import { type Track } from '../lib/track';
import { createSpotifyApi, type SpotifyChrome } from './api';

const water: Track = { title: 'Water', artists: ['Tyla'], featuring: [] };

function fakeChrome(reply: unknown) {
  const listeners: ((changes: Record<string, unknown>, areaName: string) => void)[] = [];
  const sendMessage = vi.fn(() => Promise.resolve(reply));
  const chromeApi: SpotifyChrome = {
    runtime: { sendMessage },
    storage: { onChanged: { addListener: (callback) => listeners.push(callback) } },
  };
  const emit = (changes: Record<string, unknown>, areaName = 'local') => {
    for (const listener of listeners) listener(changes, areaName);
  };
  return { chromeApi, sendMessage, emit };
}

describe('createSpotifyApi', () => {
  it('asks the background worker for song states', async () => {
    const { chromeApi, sendMessage } = fakeChrome(['new']);
    expect(await createSpotifyApi(chromeApi).songStates([water])).toEqual(['new']);
    expect(sendMessage).toHaveBeenCalledWith({ kind: 'songStates', tracks: [water] });
  });

  it('adds one song to the crate', async () => {
    const result = { added: 1, duplicates: 0, owned: 0, similar: 0 };
    const { chromeApi, sendMessage } = fakeChrome(result);
    expect(await createSpotifyApi(chromeApi).add(water)).toEqual(result);
    expect(sendMessage).toHaveBeenCalledWith({
      kind: 'crate',
      command: { action: 'add', tracks: [water] },
    });
  });

  it('turns a reported failure into an error', async () => {
    const { chromeApi } = fakeChrome({ error: 'broken' });
    await expect(createSpotifyApi(chromeApi).add(water)).rejects.toThrow('broken');
  });

  it('reports changes to the crate or library only', () => {
    const { chromeApi, emit } = fakeChrome(null);
    const onChange = vi.fn();
    createSpotifyApi(chromeApi).onChange(onChange);
    emit({ settings: {} });
    emit({ crate: [] }, 'sync');
    expect(onChange).not.toHaveBeenCalled();
    emit({ crate: [] });
    emit({ libraryVersion: 2 });
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
