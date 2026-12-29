import { describe, expect, it, vi } from 'vitest';

import { type LibraryEntry, libraryEntry } from '../lib/library';
import { type ScannedFile } from '../lib/protocol';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { type Track } from '../lib/track';
import { LibraryService, type LibraryServiceOptions, ScanProblem } from './libraryService';
import { type LibraryStore } from './libraryStore';

const WATER: Track = { title: 'Water', artists: ['Tyla'], featuring: [] };
const PERU: Track = { title: 'Peru', artists: ['Fireboy DML', 'Ed Sheeran'], featuring: [] };
const RUSH: Track = { title: 'Rush', artists: ['Ayra Starr'], featuring: [] };

function memoryStore(initial: LibraryEntry[] = []) {
  const data = new Map(initial.map((entry) => [entry.key, entry]));
  const store = {
    loadAll: vi.fn(() => Promise.resolve([...data.values()])),
    put: vi.fn((entries: readonly LibraryEntry[]) => {
      for (const entry of entries) data.set(entry.key, entry);
      return Promise.resolve();
    }),
    delete: vi.fn((keys: readonly string[]) => {
      for (const key of keys) data.delete(key);
      return Promise.resolve();
    }),
  } satisfies LibraryStore;
  return { store, data };
}

function scanned(track: Track, path: string, addedAt = 1): LibraryEntry {
  return libraryEntry(track, { source: 'scanned', path, videoId: null, addedAt });
}

function file(track: Track, path: string): ScannedFile {
  return {
    path,
    title: track.title,
    artists: track.artists,
    featuring: track.featuring,
    source: 'tags',
  };
}

function setup(initial: LibraryEntry[] = [], overrides: Partial<LibraryServiceOptions> = {}) {
  const { store, data } = memoryStore(initial);
  const onChange = vi.fn();
  const scan = vi.fn<LibraryServiceOptions['scan']>(() => Promise.resolve([]));
  const service = new LibraryService({
    store,
    scan,
    loadSettings: () => Promise.resolve({ ...DEFAULT_SETTINGS, outputDir: ' /music ' }),
    onChange,
    now: () => 50,
    ...overrides,
  });
  return { service, store, data, onChange, scan };
}

describe('LibraryService', () => {
  it('loads the store once', async () => {
    const { service, store } = setup([scanned(WATER, '/m/w.mp3')]);
    await service.query('', 0, 10);
    await service.check(PERU);
    expect(store.loadAll).toHaveBeenCalledTimes(1);
  });

  it('knows songs you have, and ones like them', async () => {
    const { service } = setup([scanned(WATER, '/m/w.mp3'), scanned(PERU, '/m/p.mp3')]);
    await expect(service.check({ ...WATER, title: 'WATER' })).resolves.toMatchObject({
      kind: 'owned',
      entry: { path: '/m/w.mp3' },
    });
    await expect(service.check({ ...WATER, title: 'Water (Remix)' })).resolves.toMatchObject({
      kind: 'similar',
    });
    await expect(
      service.check({ ...WATER, title: 'Water (Remix)', artists: ['Beyoncé'] }),
    ).resolves.toBeNull();
    await expect(service.check(RUSH)).resolves.toBeNull();
  });

  it('records downloads and refreshes what is similar', async () => {
    const { service, data, onChange } = setup();
    await expect(service.check({ ...RUSH, title: 'Rush (Remix)' })).resolves.toBeNull();
    await service.recordDownload(RUSH, '/m/Rush - Ayra Starr.mp3', 'vid');
    expect(data.get('rush|ayra starr')).toEqual({
      key: 'rush|ayra starr',
      track: RUSH,
      source: 'downloaded',
      path: '/m/Rush - Ayra Starr.mp3',
      videoId: 'vid',
      addedAt: 50,
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    await expect(service.check({ ...RUSH, title: 'Rush (Remix)' })).resolves.toMatchObject({
      kind: 'similar',
    });
  });

  it('searches and pages, newest first', async () => {
    const { service } = setup([
      scanned(WATER, '/w', 1),
      scanned(PERU, '/p', 3),
      scanned(RUSH, '/r', 2),
    ]);
    const all = await service.query('', 0, 2);
    expect(all.total).toBe(3);
    expect(all.entries.map((entry) => entry.track.title)).toEqual(['Peru', 'Rush']);
    await expect(service.query('', 2, 2)).resolves.toMatchObject({
      total: 3,
      entries: [{ track: WATER }],
    });
    await expect(service.query('sheeran', 0, 10)).resolves.toMatchObject({ total: 1 });
  });

  it('gets and removes entries by key', async () => {
    const { service, data, onChange } = setup([scanned(WATER, '/w'), scanned(PERU, '/p')]);
    await expect(service.get(['water|tyla', 'missing'])).resolves.toEqual([scanned(WATER, '/w')]);
    await service.remove(['water|tyla']);
    expect([...data.keys()]).toEqual(['peru|ed sheeran,fireboy dml']);
    expect(onChange).toHaveBeenCalled();
  });

  it('exports what matches as Markdown', async () => {
    const { service } = setup([scanned(WATER, '/w'), scanned(PERU, '/p')]);
    await expect(service.exportMarkdown('')).resolves.toBe(
      '- Peru - Fireboy DML, Ed Sheeran\n- Water - Tyla\n',
    );
    await expect(service.exportMarkdown('tyla')).resolves.toBe('- Water - Tyla\n');
  });

  describe('scan', () => {
    it('syncs the library with the output folder', async () => {
      const downloadedGone = libraryEntry(RUSH, {
        source: 'downloaded',
        path: '/m/old.mp3',
        videoId: 'v',
        addedAt: 1,
      });
      const { service, scan, data } = setup([
        scanned(WATER, '/m/old-water.mp3'),
        scanned({ ...WATER, title: 'Deleted' }, '/m/deleted.mp3'),
        downloadedGone,
      ]);
      scan.mockResolvedValueOnce([
        file(WATER, '/m/Water - Tyla.mp3'),
        file(PERU, '/m/Peru.mp3'),
        file({ ...PERU, artists: ['Ed Sheeran', 'Fireboy DML'] }, '/m/Peru copy.mp3'),
        file({ title: '  ', artists: [], featuring: [] }, '/m/untitled.mp3'),
      ]);
      await expect(service.scan()).resolves.toEqual({ found: 2, added: 1, removed: 1 });
      expect(scan).toHaveBeenCalledWith('/music');
      expect(data.get('water|tyla')).toMatchObject({
        source: 'scanned',
        path: '/m/Water - Tyla.mp3',
        addedAt: 1,
      });
      expect(data.get('peru|ed sheeran,fireboy dml')).toMatchObject({
        source: 'scanned',
        path: '/m/Peru copy.mp3',
        addedAt: 50,
      });
      expect(data.has('deleted|tyla')).toBe(false);
      expect(data.get('rush|ayra starr')).toEqual(downloadedGone);
    });

    it('needs an output folder', async () => {
      const { service, scan } = setup([], {
        loadSettings: () => Promise.resolve(DEFAULT_SETTINGS),
      });
      const scanning = service.scan();
      await expect(scanning).rejects.toBeInstanceOf(ScanProblem);
      await expect(scanning).rejects.toThrow('Set the output folder in Settings first.');
      expect(scan).not.toHaveBeenCalled();
    });
  });

  it('uses the clock by default', async () => {
    const { store, data } = memoryStore();
    const service = new LibraryService({
      store,
      scan: () => Promise.resolve([]),
      loadSettings: () => Promise.resolve(DEFAULT_SETTINGS),
      onChange: () => undefined,
    });
    await service.recordDownload(WATER, '/w', 'v');
    expect(data.get('water|tyla')?.addedAt).toBeGreaterThan(1_700_000_000_000);
  });
});
