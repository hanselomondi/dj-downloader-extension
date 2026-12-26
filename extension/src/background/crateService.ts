import {
  type AddResult,
  type CrateCommand,
  type CrateItem,
  chosenCandidate,
  type DownloadStart,
  isBusy,
  newItem,
  readCrate,
} from '../lib/crate';
import { type DownloadJob, type DownloadParams, HelperError } from '../lib/helper';
import { type Ownership } from '../lib/library';
import { isConfident, rankCandidates, searchQueries } from '../lib/matching';
import { type Progress, type SearchResult } from '../lib/protocol';
import { outputDirProblem, type Settings } from '../lib/settings';
import { displayName, type Track, trackKey } from '../lib/track';

/** The part of `HelperConnection` the crate uses. */
export interface CrateHelper {
  search(query: string, limit?: number): Promise<SearchResult[]>;
  download(params: DownloadParams, onProgress?: (progress: Progress) => void): DownloadJob;
  cancel(jobId: string): Promise<unknown>;
}

/** The part of the library the crate uses. */
export interface CrateLibrary {
  check(track: Track): Promise<Ownership | null>;
  recordDownload(track: Track, path: string, videoId: string): Promise<void>;
}

export interface CrateStore {
  load(): Promise<unknown>;
  save(items: CrateItem[]): Promise<void>;
}

export interface CrateServiceOptions {
  helper: CrateHelper;
  store: CrateStore;
  loadSettings: () => Promise<Settings>;
  library?: CrateLibrary;
  newId?: () => string;
  now?: () => number;
  /** Downloads running at once. */
  downloadConcurrency?: number;
  /** Searches running at once. */
  searchConcurrency?: number;
}

const SEARCH_LIMIT = 8;
const KEPT_CANDIDATES = 8;

/**
 * The crate and the work on it. Lives in the background service worker, which is the
 * only writer: the side panel sends commands and re-renders from storage.
 */
export class CrateService {
  private items: CrateItem[] = [];
  /** Running download jobs, by item id. */
  private readonly jobs = new Map<string, string>();
  private readonly searchQueue: string[] = [];
  private searching = 0;
  private downloading = 0;
  private saving: Promise<void> = Promise.resolve();
  private dirty = false;
  private saveRunning = false;
  private readonly newId: () => string;
  private readonly now: () => number;
  private readonly downloadConcurrency: number;
  private readonly searchConcurrency: number;

  constructor(private readonly options: CrateServiceOptions) {
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.now = options.now ?? Date.now;
    this.downloadConcurrency = options.downloadConcurrency ?? 2;
    this.searchConcurrency = options.searchConcurrency ?? 3;
  }

  /**
   * Load the stored crate. Work that was running when the worker stopped can't be
   * resumed, so those songs go back to where they were before it started.
   */
  async init(): Promise<void> {
    this.items = readCrate(await this.options.store.load()).map((item) => {
      if (item.status === 'searching') return { ...item, status: 'new' };
      if (item.status === 'queued' || item.status === 'downloading') {
        return { ...item, status: 'matched', progress: null };
      }
      return item;
    });
    this.persist();
  }

  list(): readonly CrateItem[] {
    return this.items;
  }

  /** Resolves once everything changed so far is saved. */
  async whenSaved(): Promise<void> {
    await this.saving;
  }

  /** Apply a command from the side panel. Matching and downloading carry on afterwards. */
  async handle(command: CrateCommand): Promise<AddResult | DownloadStart | null> {
    switch (command.action) {
      case 'add':
        return this.add(command.tracks, command.force);
      case 'remove':
        this.remove(command.ids);
        break;
      case 'match':
        this.match(command.ids);
        break;
      case 'choose':
        this.choose(command.id, command.videoId);
        break;
      case 'download':
        return this.download(command.ids);
      case 'cancel':
        await this.cancel(command.id);
        break;
      case 'retry':
        await this.retry(command.id);
        break;
      case 'clearDone':
        this.clearDone();
        break;
    }
    return null;
  }

  /**
   * Add songs not already in the crate. Songs the library has are skipped unless
   * `force` is set; songs like one in the library are added with a note.
   */
  async add(tracks: readonly Track[], force = false): Promise<AddResult> {
    const keys = new Set(this.items.map((item) => trackKey(item.track)));
    const fresh: CrateItem[] = [];
    let duplicates = 0;
    let owned = 0;
    let similar = 0;
    for (const track of tracks) {
      const key = trackKey(track);
      if (keys.has(key)) {
        duplicates++;
        continue;
      }
      keys.add(key);
      const ownership = force ? null : await this.options.library?.check(track);
      if (ownership?.kind === 'owned') {
        owned++;
        continue;
      }
      const item = newItem(this.newId(), track, this.now());
      if (ownership?.kind === 'similar') {
        similar++;
        item.similarTo = displayName(ownership.entry.track);
      }
      fresh.push(item);
    }
    // Another add may have run while the library was being checked.
    const present = new Set(this.items.map((item) => trackKey(item.track)));
    const added = fresh.filter((item) => !present.has(trackKey(item.track)));
    if (added.length > 0) {
      this.items = [...this.items, ...added];
      this.persist();
    }
    return {
      added: added.length,
      duplicates: duplicates + fresh.length - added.length,
      owned,
      similar,
    };
  }

  remove(ids: readonly string[]): void {
    const removing = new Set(ids);
    this.items = this.items.filter((item) => !removing.has(item.id) || isBusy(item));
    this.persist();
  }

  clearDone(): void {
    this.items = this.items.filter((item) => item.status !== 'done');
    this.persist();
  }

  /** Search for the given songs, or for every song not yet matched. */
  match(ids?: readonly string[]): void {
    const wanted = ids ? new Set(ids) : null;
    for (const item of this.items) {
      const eligible = wanted
        ? wanted.has(item.id) && !isBusy(item) && item.status !== 'done'
        : item.status === 'new';
      if (!eligible) continue;
      this.patch(item.id, { status: 'searching', error: null });
      this.searchQueue.push(item.id);
    }
    this.pumpSearches();
  }

  choose(id: string, videoId: string): void {
    const item = this.find(id);
    if (!item || isBusy(item) || item.status === 'done') return;
    if (!item.candidates.some((candidate) => candidate.videoId === videoId)) return;
    this.patch(id, { chosen: videoId, status: 'matched', error: null });
  }

  /** Queue the given matched songs, or every matched song. */
  async download(ids?: readonly string[]): Promise<DownloadStart> {
    const problem = outputDirProblem((await this.options.loadSettings()).outputDir);
    if (problem !== null) {
      return { queued: 0, problem: `Set the output folder in Settings first. ${problem}` };
    }
    const wanted = ids ? new Set(ids) : null;
    let queued = 0;
    for (const item of this.items) {
      const ready = item.status === 'matched' || (item.status === 'failed' && item.chosen);
      if (!ready || (wanted && !wanted.has(item.id))) continue;
      this.patch(item.id, { status: 'queued', error: null, progress: null });
      queued++;
    }
    this.pumpDownloads();
    return { queued };
  }

  async cancel(id: string): Promise<void> {
    const item = this.find(id);
    if (item?.status === 'queued') {
      this.patch(id, { status: 'matched' });
      return;
    }
    const jobId = this.jobs.get(id);
    // The running download then ends with `cancelled`, which puts the song back.
    if (jobId !== undefined) await this.options.helper.cancel(jobId);
  }

  /** Try the failed step again: the download if a match was chosen, otherwise the search. */
  async retry(id: string): Promise<void> {
    const item = this.find(id);
    if (!item || (item.status !== 'failed' && item.status !== 'no-match')) return;
    if (item.status === 'failed' && item.chosen) {
      await this.download([id]);
    } else {
      this.match([id]);
    }
  }

  private pumpSearches(): void {
    while (this.searching < this.searchConcurrency) {
      const id = this.searchQueue.shift();
      if (id === undefined) return;
      const item = this.find(id);
      if (item?.status !== 'searching') continue;
      this.searching++;
      void this.runSearch(item).finally(() => {
        this.searching--;
        this.pumpSearches();
      });
    }
  }

  private async runSearch(item: CrateItem): Promise<void> {
    const { helper } = this.options;
    const [first, second] = searchQueries(item.track);
    try {
      let ranked = rankCandidates(item.track, await helper.search(first, SEARCH_LIMIT));
      if (!isConfident(ranked[0])) {
        const more = await helper.search(second, SEARCH_LIMIT);
        ranked = rankCandidates(item.track, [...ranked, ...more]);
      }
      const candidates = ranked.slice(0, KEPT_CANDIDATES);
      const best = candidates[0];
      this.patch(item.id, {
        status: best ? 'matched' : 'no-match',
        candidates,
        chosen: best?.videoId ?? null,
      });
    } catch (error) {
      this.patch(item.id, { status: 'failed', chosen: null, error: describe(error) });
    }
  }

  private pumpDownloads(): void {
    while (this.downloading < this.downloadConcurrency) {
      const item = this.items.find((candidate) => candidate.status === 'queued');
      if (item === undefined) return;
      this.downloading++;
      this.patch(item.id, { status: 'downloading' });
      void this.runDownload(item).finally(() => {
        this.downloading--;
        this.pumpDownloads();
      });
    }
  }

  private async runDownload(item: CrateItem): Promise<void> {
    const candidate = chosenCandidate(item);
    if (candidate === undefined) {
      this.patch(item.id, { status: 'failed', chosen: null, error: 'Pick a match first.' });
      return;
    }
    try {
      const settings = await this.options.loadSettings();
      const { track } = item;
      const params: DownloadParams = {
        videoId: candidate.videoId,
        outputDir: settings.outputDir.trim(),
        title: track.title,
        artists: track.artists,
        featuring: track.featuring,
        format: settings.format,
        ...(settings.format === 'mp3' ? { bitrateKbps: settings.bitrateKbps } : {}),
        ...(candidate.album ? { album: candidate.album } : {}),
      };
      const job = this.options.helper.download(params, (progress) => {
        this.patch(item.id, { progress: { stage: progress.stage, percent: progress.percent } });
      });
      this.jobs.set(item.id, job.jobId);
      const done = await job.done;
      this.patch(item.id, {
        status: 'done',
        path: done.path,
        skipped: done.skipped,
        progress: null,
      });
      await this.options.library
        ?.recordDownload(item.track, done.path, candidate.videoId)
        .catch((error: unknown) => {
          console.error('CrateDigger: could not record the download in the library', error);
        });
    } catch (error) {
      const cancelled = error instanceof HelperError && error.code === 'cancelled';
      this.patch(item.id, {
        status: cancelled ? 'matched' : 'failed',
        error: cancelled ? null : describe(error),
        progress: null,
      });
    } finally {
      this.jobs.delete(item.id);
    }
  }

  private find(id: string): CrateItem | undefined {
    return this.items.find((item) => item.id === id);
  }

  /** Change one song, if it is still in the crate, and save. */
  private patch(id: string, change: Partial<CrateItem>): void {
    const current = this.find(id);
    if (current === undefined) return;
    this.items = this.items.map((item) => (item === current ? { ...item, ...change } : item));
    this.persist();
  }

  /**
   * Save the crate. Saves never overlap: changes made during a save are written by one
   * more save afterwards, so bursts of progress events cost a few writes, not hundreds.
   */
  private persist(): void {
    this.dirty = true;
    if (this.saveRunning) return;
    this.saveRunning = true;
    this.saving = (async () => {
      while (this.dirty) {
        this.dirty = false;
        try {
          await this.options.store.save(this.items);
        } catch (error) {
          console.error('CrateDigger: could not save the crate', error);
        }
      }
      this.saveRunning = false;
    })();
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
