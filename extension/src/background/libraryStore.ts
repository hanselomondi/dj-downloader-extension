import { type LibraryEntry } from '../lib/library';

/** Durable storage for the library. */
export interface LibraryStore {
  loadAll(): Promise<LibraryEntry[]>;
  put(entries: readonly LibraryEntry[]): Promise<void>;
  delete(keys: readonly string[]): Promise<void>;
}

const DB_VERSION = 1;
const STORE = 'library';

/**
 * The library in IndexedDB, one record per song, so a download or scan writes only what
 * changed instead of the whole library.
 */
export class IdbLibraryStore implements LibraryStore {
  private db: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly factory: IDBFactory,
    private readonly name = 'cratedigger',
  ) {}

  async loadAll(): Promise<LibraryEntry[]> {
    const db = await this.open();
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    return (await settle(request)) as LibraryEntry[];
  }

  async put(entries: readonly LibraryEntry[]): Promise<void> {
    await this.write((store) => {
      for (const entry of entries) store.put(entry);
    });
  }

  async delete(keys: readonly string[]): Promise<void> {
    await this.write((store) => {
      for (const key of keys) store.delete(key);
    });
  }

  private async write(change: (store: IDBObjectStore) => void): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(STORE, 'readwrite');
    change(transaction.objectStore(STORE));
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => {
        resolve();
      };
      transaction.onerror = () => {
        reject(transaction.error ?? new Error('IndexedDB write failed'));
      };
    });
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const request = this.factory.open(this.name, DB_VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB could not be opened'));
      };
    });
    return this.db;
  }
}

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('IndexedDB request failed'));
    };
  });
}
