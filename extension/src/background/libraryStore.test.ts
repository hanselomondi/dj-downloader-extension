import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';

import { type LibraryEntry, libraryEntry } from '../lib/library';
import { IdbLibraryStore } from './libraryStore';

const WATER = libraryEntry(
  { title: 'Water', artists: ['Tyla'], featuring: [] },
  { source: 'downloaded', path: '/m/Water - Tyla.mp3', videoId: 'v1', addedAt: 1 },
);
const PERU = libraryEntry(
  { title: 'Peru', artists: ['Fireboy DML'], featuring: [] },
  { source: 'scanned', path: '/m/Peru.mp3', videoId: null, addedAt: 2 },
);

describe('IdbLibraryStore', () => {
  it('stores, updates and deletes entries', async () => {
    const factory = new IDBFactory();
    const store = new IdbLibraryStore(factory);
    await expect(store.loadAll()).resolves.toEqual([]);
    await store.put([WATER, PERU]);
    await store.put([{ ...WATER, path: '/elsewhere.mp3' }]);
    await store.delete(['peru|fireboy dml']);

    // A second store sees what the first wrote.
    const reopened = new IdbLibraryStore(factory);
    await expect(reopened.loadAll()).resolves.toEqual([{ ...WATER, path: '/elsewhere.mp3' }]);
  });

  it('keeps separate databases apart', async () => {
    const factory = new IDBFactory();
    await new IdbLibraryStore(factory, 'one').put([WATER]);
    await expect(new IdbLibraryStore(factory, 'two').loadAll()).resolves.toEqual([]);
  });

  it('reports a database that cannot be opened', async () => {
    const factory = new IDBFactory();
    // A newer version on disk makes opening at version 1 fail.
    await new Promise<void>((resolve) => {
      const request = factory.open('cratedigger', 5);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    await expect(new IdbLibraryStore(factory).loadAll()).rejects.toMatchObject({
      name: 'VersionError',
    });
  });

  it('reports failed requests and writes', async () => {
    const failing = fakeFactory();
    const store = new IdbLibraryStore(failing.factory);
    const loading = store.loadAll();
    failing.open.succeed();
    await Promise.resolve();
    failing.request.fail(null);
    await expect(loading).rejects.toThrow('IndexedDB request failed');

    const writing = store.put([WATER]);
    await Promise.resolve();
    await Promise.resolve();
    failing.transaction.fail(null);
    await expect(writing).rejects.toThrow('IndexedDB write failed');

    const broken = fakeFactory();
    const reading = new IdbLibraryStore(broken.factory).loadAll();
    broken.open.fail(null);
    await expect(reading).rejects.toThrow('IndexedDB could not be opened');
  });
});

/**
 * A hand-made IndexedDB whose requests fail on demand, with no error attached, to cover
 * the fallbacks that real browsers never reach.
 */
function fakeFactory() {
  const handlers = <T>(result: T) => {
    const request = {
      result,
      error: null as DOMException | null,
      onsuccess: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onupgradeneeded: null as (() => void) | null,
      oncomplete: null as (() => void) | null,
    };
    return {
      request,
      succeed: () => request.onsuccess?.(),
      fail: (error: DOMException | null) => {
        request.error = error;
        request.onerror?.();
      },
    };
  };
  const get = handlers<LibraryEntry[]>([]);
  const tx = handlers<null>(null);
  const store = { getAll: () => get.request, put: () => undefined, delete: () => undefined };
  const db = { transaction: () => Object.assign(tx.request, { objectStore: () => store }) };
  const open = handlers(db);
  const factory = { open: () => open.request } as unknown as IDBFactory;
  return {
    factory,
    open,
    request: { fail: get.fail },
    transaction: {
      fail: (error: DOMException | null) => {
        tx.request.error = error;
        tx.request.onerror?.();
      },
    },
  };
}
