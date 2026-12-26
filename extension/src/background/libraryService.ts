import {
  baseTitle,
  compareEntries,
  isSimilar,
  type LibraryEntry,
  libraryEntry,
  type LibraryPage,
  matchesSearch,
  type Ownership,
  type ScanSummary,
  toMarkdown,
} from '../lib/library';
import { type ScannedFile } from '../lib/protocol';
import { outputDirProblem, type Settings } from '../lib/settings';
import { normalize, type Track, trackKey } from '../lib/track';
import { type LibraryStore } from './libraryStore';

export interface LibraryServiceOptions {
  store: LibraryStore;
  scan: (outputDir: string) => Promise<ScannedFile[]>;
  loadSettings: () => Promise<Settings>;
  /** Called after every change, so the side panel can refresh. */
  onChange: () => void;
  now?: () => number;
}

/** Why a scan couldn't start. */
export class ScanProblem extends Error {
  override readonly name = 'ScanProblem';
}

/**
 * The songs the DJ already has. Loaded into memory once (a few thousand songs is small),
 * searched there, and written to IndexedDB song by song.
 */
export class LibraryService {
  private loading: Promise<Map<string, LibraryEntry>> | null = null;
  private readonly now: () => number;
  /** Entries by base title, for finding similar songs; rebuilt after changes. */
  private byBaseTitle: Map<string, LibraryEntry[]> | null = null;

  constructor(private readonly options: LibraryServiceOptions) {
    this.now = options.now ?? Date.now;
  }

  /** Whether the library has this song, or something very like it. */
  async check(track: Track): Promise<Ownership | null> {
    const entries = await this.load();
    const exact = entries.get(trackKey(track));
    if (exact) return { kind: 'owned', entry: exact };
    const sameTitle = this.similarIndex(entries).get(baseTitle(track.title)) ?? [];
    const similar = sameTitle.find((entry) => isSimilar(track, entry.track));
    return similar ? { kind: 'similar', entry: similar } : null;
  }

  /** Note a finished download. */
  async recordDownload(track: Track, path: string, videoId: string): Promise<void> {
    const entry = libraryEntry(track, {
      source: 'downloaded',
      path,
      videoId,
      addedAt: this.now(),
    });
    await this.save([entry], []);
  }

  async query(text: string, offset: number, limit: number): Promise<LibraryPage> {
    const matching = [...(await this.load()).values()]
      .filter((entry) => matchesSearch(entry, text))
      .sort(compareEntries);
    return { entries: matching.slice(offset, offset + limit), total: matching.length };
  }

  async get(keys: readonly string[]): Promise<LibraryEntry[]> {
    const entries = await this.load();
    return keys.flatMap((key) => entries.get(key) ?? []);
  }

  async remove(keys: readonly string[]): Promise<void> {
    await this.save([], keys);
  }

  async exportMarkdown(text: string): Promise<string> {
    const { entries } = await this.query(text, 0, Number.POSITIVE_INFINITY);
    return toMarkdown(entries);
  }

  /**
   * Bring the library in line with the output folder: add songs found there, update
   * where known songs are, and drop scanned songs that are gone. Downloads stay in the
   * history even if their file was moved.
   */
  async scan(): Promise<ScanSummary> {
    const outputDir = (await this.options.loadSettings()).outputDir.trim();
    const problem = outputDirProblem(outputDir);
    if (problem !== null)
      throw new ScanProblem(`Set the output folder in Settings first. ${problem}`);
    const files = await this.options.scan(outputDir);
    const entries = await this.load();

    const found = new Map<string, LibraryEntry>();
    for (const file of files) {
      const track: Track = { title: file.title, artists: file.artists, featuring: file.featuring };
      if (normalize(track.title) === '') continue;
      const key = trackKey(track);
      const known = entries.get(key) ?? found.get(key);
      found.set(
        key,
        known
          ? { ...known, path: file.path }
          : libraryEntry(track, {
              source: 'scanned',
              path: file.path,
              videoId: null,
              addedAt: this.now(),
            }),
      );
    }
    const gone = [...entries.values()]
      .filter((entry) => entry.source === 'scanned' && !found.has(entry.key))
      .map((entry) => entry.key);
    const added = [...found.keys()].filter((key) => !entries.has(key)).length;
    await this.save([...found.values()], gone);
    return { found: found.size, added, removed: gone.length };
  }

  private load(): Promise<Map<string, LibraryEntry>> {
    this.loading ??= this.options.store
      .loadAll()
      .then((all) => new Map(all.map((entry) => [entry.key, entry])));
    return this.loading;
  }

  private similarIndex(entries: Map<string, LibraryEntry>): Map<string, LibraryEntry[]> {
    if (this.byBaseTitle === null) {
      this.byBaseTitle = new Map();
      for (const entry of entries.values()) {
        const title = baseTitle(entry.track.title);
        this.byBaseTitle.set(title, [...(this.byBaseTitle.get(title) ?? []), entry]);
      }
    }
    return this.byBaseTitle;
  }

  private async save(put: readonly LibraryEntry[], removed: readonly string[]): Promise<void> {
    const entries = await this.load();
    for (const entry of put) entries.set(entry.key, entry);
    for (const key of removed) entries.delete(key);
    this.byBaseTitle = null;
    const { store } = this.options;
    if (put.length > 0) await store.put(put);
    if (removed.length > 0) await store.delete(removed);
    this.options.onChange();
  }
}
