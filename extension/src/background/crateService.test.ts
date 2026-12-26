import { afterEach, describe, expect, it, vi } from 'vitest';

import { type CrateItem, newItem } from '../lib/crate';
import { libraryEntry } from '../lib/library';
import { type DownloadParams, HelperError } from '../lib/helper';
import { type Done, type Progress, type SearchResult } from '../lib/protocol';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';
import { type Track } from '../lib/track';
import { type CrateHelper, CrateService, type CrateServiceOptions } from './crateService';

const WATER: Track = { title: 'Water', artists: ['Tyla'], featuring: [] };
const PERU: Track = { title: 'Peru', artists: ['Fireboy DML', 'Ed Sheeran'], featuring: [] };
const RUSH: Track = { title: 'Rush', artists: ['Ayra Starr'], featuring: [] };

function song(track: Track, videoId: string, overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    videoId,
    title: track.title,
    artists: track.artists,
    durationSec: 200,
    thumbnailUrl: null,
    album: 'Album',
    kind: 'song',
    ...overrides,
  };
}

interface PendingSearch {
  query: string;
  limit: number | undefined;
  resolve: (results: SearchResult[]) => void;
  reject: (error: Error) => void;
}

interface PendingDownload {
  params: DownloadParams;
  jobId: string;
  progress: (progress: Progress) => void;
  resolve: (done: Done) => void;
  reject: (error: Error) => void;
}

function fakeHelper() {
  const searches: PendingSearch[] = [];
  const downloads: PendingDownload[] = [];
  let jobs = 0;
  const cancel = vi.fn<CrateHelper['cancel']>(() => Promise.resolve(null));
  const helper: CrateHelper = {
    search: (query, limit) =>
      new Promise((resolve, reject) => {
        searches.push({ query, limit, resolve, reject });
      }),
    download: (params, onProgress) => {
      const jobId = `job-${String(++jobs)}`;
      const done = new Promise<Done>((resolve, reject) => {
        downloads.push({
          params,
          jobId,
          progress: (progress) => onProgress?.(progress),
          resolve,
          reject,
        });
      });
      return { jobId, done };
    },
    cancel,
  };
  return { helper, searches, downloads, cancel };
}

/** Let promise callbacks run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function setup(
  stored: unknown = [],
  overrides: Partial<CrateServiceOptions> = {},
  settings: Partial<Settings> = { outputDir: '/music' },
) {
  const fake = fakeHelper();
  let saved: unknown = stored;
  const save = vi.fn((items: CrateItem[]) => {
    saved = items;
    return Promise.resolve();
  });
  let next = 0;
  const currentSettings: Settings = { ...DEFAULT_SETTINGS, ...settings };
  const service = new CrateService({
    helper: fake.helper,
    store: { load: () => Promise.resolve(stored), save },
    loadSettings: () => Promise.resolve(currentSettings),
    newId: () => `item-${String(++next)}`,
    now: () => 1000,
    ...overrides,
  });
  await service.init();
  await service.whenSaved();
  const byId = (id: string) => service.list().find((item) => item.id === id);
  return { service, ...fake, save, saved: () => saved, byId, settings: currentSettings };
}

function storedItem(id: string, track: Track, overrides: Partial<CrateItem> = {}): CrateItem {
  return { ...newItem(id, track, 1), ...overrides };
}

/** A stored item already matched to `videoId`. */
function matchedItem(id: string, track: Track, videoId = `${id}-video`): CrateItem {
  return storedItem(id, track, {
    status: 'matched',
    candidates: [{ ...song(track, videoId), score: 1 }],
    chosen: videoId,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('loading', () => {
  it('puts interrupted work back where it was', async () => {
    const { service } = await setup([
      storedItem('a', WATER, { status: 'searching' }),
      storedItem('b', PERU, { status: 'queued' }),
      storedItem('c', RUSH, { status: 'downloading', progress: { stage: 'tagging', percent: 3 } }),
      storedItem('d', RUSH, { status: 'done' }),
    ]);
    expect(service.list().map((item) => [item.status, item.progress])).toEqual([
      ['new', null],
      ['matched', null],
      ['matched', null],
      ['done', null],
    ]);
  });

  it('starts empty when nothing usable is stored', async () => {
    const { service, saved } = await setup({ not: 'a list' });
    expect(service.list()).toEqual([]);
    expect(saved()).toEqual([]);
  });
});

describe('adding and removing', () => {
  it('adds new songs and skips ones already there or listed twice', async () => {
    const { service, saved } = await setup([storedItem('old', WATER)]);
    const result = await service.add([
      { ...WATER, title: 'WATER' },
      PERU,
      { ...PERU, artists: ['Ed Sheeran', 'Fireboy DML'] },
    ]);
    expect(result).toEqual({ added: 1, duplicates: 2, owned: 0, similar: 0 });
    await service.whenSaved();
    expect(saved()).toEqual([storedItem('old', WATER), newItem('item-1', PERU, 1000)]);
  });

  it('does not save when nothing was added', async () => {
    const { service, save } = await setup([storedItem('old', WATER)]);
    save.mockClear();
    expect(await service.add([WATER])).toEqual({ added: 0, duplicates: 1, owned: 0, similar: 0 });
    await service.whenSaved();
    expect(save).not.toHaveBeenCalled();
  });

  it('removes songs, except ones being worked on', async () => {
    const { service } = await setup([
      storedItem('a', WATER),
      storedItem('b', PERU, { status: 'downloading' }),
      storedItem('c', RUSH),
    ]);
    // b was recovered to matched by init; make it busy again.
    service.match(['b']);
    service.remove(['a', 'b']);
    expect(service.list().map((item) => item.id)).toEqual(['b', 'c']);
  });

  it('clears finished songs', async () => {
    const { service } = await setup([
      storedItem('a', WATER, { status: 'done' }),
      storedItem('b', PERU),
    ]);
    service.clearDone();
    expect(service.list().map((item) => item.id)).toEqual(['b']);
  });
});

describe('matching', () => {
  it('searches artist first and picks the best result', async () => {
    const { service, searches, byId } = await setup([storedItem('a', WATER)]);
    service.match();
    expect(byId('a')?.status).toBe('searching');
    expect(searches.map((search) => [search.query, search.limit])).toEqual([['Tyla Water', 8]]);
    searches[0]?.resolve([
      song(WATER, 'cover', { title: 'Water (Cover)', artists: ['Someone'] }),
      song(WATER, 'orig'),
    ]);
    await flush();
    expect(searches).toHaveLength(1);
    expect(byId('a')).toMatchObject({ status: 'matched', chosen: 'orig' });
    expect(byId('a')?.candidates.map((candidate) => candidate.videoId)).toEqual(['orig', 'cover']);
  });

  it('tries the second query when unsure, keeping the best of both', async () => {
    const { service, searches, byId } = await setup([storedItem('a', WATER)]);
    service.match();
    searches[0]?.resolve([song(WATER, 'meh', { artists: ['Beyoncé'] })]);
    await flush();
    expect(searches[1]?.query).toBe('Water Tyla');
    searches[1]?.resolve([song(WATER, 'orig'), song(WATER, 'meh', { artists: ['Beyoncé'] })]);
    await flush();
    expect(byId('a')?.chosen).toBe('orig');
    expect(byId('a')?.candidates).toHaveLength(2);
  });

  it('reports no match', async () => {
    const { service, searches, byId } = await setup([storedItem('a', WATER)]);
    service.match();
    searches[0]?.resolve([]);
    await flush();
    searches[1]?.resolve([]);
    await flush();
    expect(byId('a')).toMatchObject({ status: 'no-match', chosen: null, candidates: [] });
  });

  it('reports a failed search', async () => {
    const { service, searches, byId } = await setup([storedItem('a', WATER)]);
    service.match();
    searches[0]?.reject(new HelperError('search_failed', 'YouTube Music is unreachable'));
    await flush();
    expect(byId('a')).toMatchObject({ status: 'failed', error: 'YouTube Music is unreachable' });
  });

  it('reports a search that fails with something other than an Error', async () => {
    const { service, searches, byId } = await setup([storedItem('a', WATER)]);
    service.match();
    (searches[0]?.reject as (reason: unknown) => void)('offline');
    await flush();
    expect(byId('a')).toMatchObject({ status: 'failed', error: 'offline' });
  });

  it('runs a few searches at a time', async () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => storedItem(id, { ...WATER, title: id }));
    const { service, searches } = await setup(items, { searchConcurrency: 2 });
    service.match();
    expect(searches).toHaveLength(2);
    searches[0]?.reject(new Error('x'));
    await flush();
    expect(searches).toHaveLength(3);
  });

  it('matches only the songs asked for, when they are free', async () => {
    const { service, searches, byId } = await setup([
      storedItem('new', WATER),
      storedItem('failed', PERU, { status: 'failed', error: 'old' }),
      storedItem('done', RUSH, { status: 'done' }),
    ]);
    service.match(['failed', 'done', 'missing']);
    expect(searches.map((search) => search.query)).toEqual(['Fireboy DML Ed Sheeran Peru']);
    expect(byId('failed')).toMatchObject({ status: 'searching', error: null });
    expect(byId('new')?.status).toBe('new');
    expect(byId('done')?.status).toBe('done');
  });

  it('forgets songs removed while waiting or searching', async () => {
    const items = ['a', 'b'].map((id) => storedItem(id, { ...WATER, title: id }));
    const { service, searches } = await setup(items, { searchConcurrency: 1 });
    service.match();
    // remove() refuses busy songs, so reach in to prove the guards hold anyway.
    (service as unknown as { items: CrateItem[] }).items = [];
    searches[0]?.resolve([]);
    await flush();
    searches[1]?.resolve([]);
    await flush();
    expect(searches).toHaveLength(2); // b never started
    expect(service.list()).toEqual([]);
  });
});

describe('the library', () => {
  function fakeLibrary(owned: Track[], similar: Track[]) {
    const isIn = (list: Track[], track: Track) => list.some((other) => other.title === track.title);
    return {
      check: vi.fn((track: Track) =>
        Promise.resolve(
          isIn(owned, track)
            ? { kind: 'owned' as const, entry: libraryEntry(track, ENTRY) }
            : isIn(similar, track)
              ? {
                  kind: 'similar' as const,
                  entry: libraryEntry({ ...track, title: `${track.title} (Remix)` }, ENTRY),
                }
              : null,
        ),
      ),
      recordDownload: vi.fn(() => Promise.resolve()),
    };
  }
  const ENTRY = { source: 'scanned' as const, path: null, videoId: null, addedAt: 1 };

  it('skips songs you have and flags ones like them', async () => {
    const library = fakeLibrary([WATER], [PERU]);
    const { service } = await setup([], { library });
    await expect(service.add([WATER, PERU, RUSH])).resolves.toEqual({
      added: 2,
      duplicates: 0,
      owned: 1,
      similar: 1,
    });
    expect(service.list().map((item) => [item.track.title, item.similarTo])).toEqual([
      ['Peru', 'Peru (Remix) - Fireboy DML, Ed Sheeran'],
      ['Rush', undefined],
    ]);
  });

  it('adds anything when forced', async () => {
    const library = fakeLibrary([WATER], []);
    const { service } = await setup([], { library });
    await expect(service.add([WATER], true)).resolves.toMatchObject({ added: 1, owned: 0 });
    expect(library.check).not.toHaveBeenCalled();
    await expect(
      service.handle({ action: 'add', tracks: [RUSH], force: true }),
    ).resolves.toMatchObject({
      added: 1,
    });
  });

  it('does not add a song twice when two adds overlap', async () => {
    const { service } = await setup([], { library: fakeLibrary([], []) });
    const [first, second] = await Promise.all([service.add([WATER]), service.add([WATER])]);
    expect(first.added + second.added).toBe(1);
    expect(first.duplicates + second.duplicates).toBe(1);
    expect(service.list()).toHaveLength(1);
  });

  it('records finished downloads, and carries on if that fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const library = fakeLibrary([], []);
    library.recordDownload.mockRejectedValueOnce(new Error('disk full'));
    const { service, downloads, byId } = await setup(
      [matchedItem('a', WATER), matchedItem('b', PERU)],
      {
        library,
      },
    );
    await service.download();
    await flush();
    const finish = (index: number, path: string) =>
      downloads[index]?.resolve({ type: 'done', requestId: 'j', jobId: 'j', path, skipped: false });
    finish(0, '/music/Water - Tyla.mp3');
    finish(1, '/music/Peru.mp3');
    await flush();
    expect(library.recordDownload).toHaveBeenCalledWith(
      WATER,
      '/music/Water - Tyla.mp3',
      'a-video',
    );
    expect(library.recordDownload).toHaveBeenCalledWith(PERU, '/music/Peru.mp3', 'b-video');
    expect(error).toHaveBeenCalledWith(
      'CrateDigger: could not record the download in the library',
      expect.any(Error),
    );
    expect(byId('a')?.status).toBe('done');
  });
});

describe('choosing a match', () => {
  it('switches to another candidate', async () => {
    const item = storedItem('a', WATER, {
      status: 'failed',
      candidates: [
        { ...song(WATER, 'one'), score: 1 },
        { ...song(WATER, 'two'), score: 0.5 },
      ],
      chosen: 'one',
      error: 'boom',
    });
    const { service, byId } = await setup([item]);
    service.choose('a', 'two');
    expect(byId('a')).toMatchObject({ chosen: 'two', status: 'matched', error: null });
  });

  it('ignores unknown videos, missing songs, and busy or finished songs', async () => {
    const { service, byId } = await setup([
      matchedItem('a', WATER, 'one'),
      { ...matchedItem('b', PERU, 'p'), status: 'done' },
    ]);
    service.choose('a', 'nope');
    service.choose('missing', 'one');
    service.choose('b', 'p');
    expect(byId('a')?.chosen).toBe('one');
    expect(byId('b')?.status).toBe('done');
    service.match(['a']);
    service.choose('a', 'one');
    expect(byId('a')?.status).toBe('searching');
  });
});

describe('downloading', () => {
  it('needs an output folder first', async () => {
    const { service, downloads, byId } = await setup(
      [matchedItem('a', WATER)],
      {},
      { outputDir: '' },
    );
    await expect(service.download()).resolves.toEqual({
      queued: 0,
      problem:
        'Set the output folder in Settings first. Choose the folder your songs are saved in.',
    });
    expect(downloads).toHaveLength(0);
    expect(byId('a')?.status).toBe('matched');
  });

  it('downloads matched songs two at a time with the chosen settings', async () => {
    const { service, downloads, byId } = await setup(
      [
        matchedItem('a', WATER),
        matchedItem('b', PERU),
        { ...matchedItem('c', RUSH), status: 'failed', error: 'old' },
        storedItem('d', RUSH),
      ],
      {},
      { outputDir: ' /music ', bitrateKbps: 192 },
    );
    await expect(service.download()).resolves.toEqual({ queued: 3 });
    expect(downloads).toHaveLength(2);
    expect(downloads[0]?.params).toEqual({
      videoId: 'a-video',
      outputDir: '/music',
      title: 'Water',
      artists: ['Tyla'],
      featuring: [],
      format: 'mp3',
      bitrateKbps: 192,
      album: 'Album',
    });
    expect(byId('c')).toMatchObject({ status: 'queued', error: null });
    expect(byId('d')?.status).toBe('new');

    downloads[0]?.progress({ type: 'progress', jobId: 'job-1', stage: 'converting', percent: 40 });
    expect(byId('a')).toMatchObject({
      status: 'downloading',
      progress: { stage: 'converting', percent: 40 },
    });

    downloads[0]?.resolve({
      type: 'done',
      requestId: 'job-1',
      jobId: 'job-1',
      path: '/music/Water - Tyla.mp3',
      skipped: true,
    });
    await flush();
    expect(byId('a')).toMatchObject({
      status: 'done',
      path: '/music/Water - Tyla.mp3',
      skipped: true,
      progress: null,
    });
    expect(downloads).toHaveLength(3);
    expect(downloads[2]?.params.videoId).toBe('c-video');
  });

  it('sends no bitrate or album when they do not apply', async () => {
    const item = matchedItem('a', WATER);
    const noAlbum = { ...item, candidates: [{ ...song(WATER, 'a-video'), album: null, score: 1 }] };
    const { service, downloads } = await setup([noAlbum], {}, { outputDir: '/v', format: 'mp4' });
    await service.download();
    await flush();
    expect(downloads[0]?.params).not.toHaveProperty('bitrateKbps');
    expect(downloads[0]?.params).not.toHaveProperty('album');
    expect(downloads[0]?.params.format).toBe('mp4');
  });

  it('downloads only the songs asked for', async () => {
    const { service, byId } = await setup([matchedItem('a', WATER), matchedItem('b', PERU)]);
    await expect(service.download(['b'])).resolves.toEqual({ queued: 1 });
    expect(byId('a')?.status).toBe('matched');
  });

  it('reports a failed download and puts a cancelled one back', async () => {
    const { service, downloads, byId } = await setup([
      matchedItem('a', WATER),
      matchedItem('b', PERU),
    ]);
    await service.download();
    await flush();
    downloads[0]?.reject(new HelperError('ffmpeg_missing', 'ffmpeg is not installed'));
    downloads[1]?.reject(new HelperError('cancelled', 'Cancelled'));
    await flush();
    expect(byId('a')).toMatchObject({ status: 'failed', error: 'ffmpeg is not installed' });
    expect(byId('b')).toMatchObject({ status: 'matched', error: null, progress: null });
  });

  it('fails a song whose chosen match is missing', async () => {
    const broken = { ...matchedItem('a', WATER), chosen: 'gone' };
    const { service, downloads, byId } = await setup([broken]);
    await service.download();
    await flush();
    expect(downloads).toHaveLength(0);
    expect(byId('a')).toMatchObject({
      status: 'failed',
      chosen: null,
      error: 'Pick a match first.',
    });
  });
});

describe('cancelling and retrying', () => {
  it('unqueues a waiting song and cancels a running one', async () => {
    const items = ['a', 'b', 'c'].map((id) => matchedItem(id, { ...WATER, title: id }));
    const { service, cancel, byId } = await setup(items);
    await service.download();
    await flush();
    await service.cancel('c');
    expect(byId('c')?.status).toBe('matched');
    await service.cancel('a');
    expect(cancel).toHaveBeenCalledWith('job-1');
    await service.cancel('missing');
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('retries the step that failed', async () => {
    const { service, searches, downloads, byId } = await setup([
      { ...matchedItem('dl', WATER), status: 'failed' },
      storedItem('search', PERU, { status: 'failed' }),
      storedItem('none', RUSH, { status: 'no-match' }),
      matchedItem('fine', RUSH),
    ]);
    await service.retry('dl');
    await service.retry('search');
    await service.retry('none');
    await service.retry('fine');
    await service.retry('missing');
    await flush();
    expect(downloads.map((download) => download.params.videoId)).toEqual(['dl-video']);
    expect(searches).toHaveLength(2);
    expect(byId('fine')?.status).toBe('matched');
  });
});

describe('handle', () => {
  it('dispatches every command', async () => {
    const { service, searches, cancel, byId } = await setup([
      matchedItem('a', WATER),
      { ...matchedItem('b', PERU), status: 'done' },
      storedItem('c', RUSH, { status: 'no-match' }),
    ]);
    await expect(service.handle({ action: 'add', tracks: [WATER] })).resolves.toEqual({
      added: 0,
      duplicates: 1,
      owned: 0,
      similar: 0,
    });
    await expect(
      service.handle({ action: 'choose', id: 'a', videoId: 'a-video' }),
    ).resolves.toBeNull();
    await expect(service.handle({ action: 'download', ids: ['a'] })).resolves.toEqual({
      queued: 1,
    });
    await flush();
    await expect(service.handle({ action: 'cancel', id: 'a' })).resolves.toBeNull();
    expect(cancel).toHaveBeenCalledWith('job-1');
    await expect(service.handle({ action: 'retry', id: 'c' })).resolves.toBeNull();
    expect(byId('c')?.status).toBe('searching');
    await expect(service.handle({ action: 'match', ids: ['c'] })).resolves.toBeNull();
    expect(searches).toHaveLength(1);
    await expect(service.handle({ action: 'clearDone' })).resolves.toBeNull();
    expect(byId('b')).toBeUndefined();
    await expect(service.handle({ action: 'remove', ids: ['a'] })).resolves.toBeNull();
    expect(byId('a')).toBeDefined(); // still downloading
  });
});

describe('saving', () => {
  it('coalesces changes made while a save runs', async () => {
    const { service, save } = await setup([]);
    let release: () => void = () => undefined;
    save.mockClear();
    save.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await service.add([WATER]);
    await service.add([PERU]);
    await service.add([RUSH]);
    release();
    await service.whenSaved();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]?.[0]).toHaveLength(3);
  });

  it('logs a failed save and keeps going', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { service, save } = await setup([]);
    save.mockRejectedValueOnce(new Error('QUOTA_BYTES'));
    await service.add([WATER]);
    await service.whenSaved();
    expect(error).toHaveBeenCalledWith('CrateDigger: could not save the crate', expect.any(Error));
    await service.add([PERU]);
    await service.whenSaved();
    expect(save).toHaveBeenLastCalledWith([expect.anything(), expect.anything()]);
  });

  it('uses random ids and the clock by default', async () => {
    const service = new CrateService({
      helper: fakeHelper().helper,
      store: { load: () => Promise.resolve([]), save: () => Promise.resolve() },
      loadSettings: () => Promise.resolve(DEFAULT_SETTINGS),
    });
    await service.init();
    await service.add([WATER]);
    const [item] = service.list();
    expect(item?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(item?.addedAt).toBeGreaterThan(1_700_000_000_000);
  });
});
