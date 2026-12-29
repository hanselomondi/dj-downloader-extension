import { type Candidate } from './matching';
import { type ProgressStage } from './protocol';
import { type Track } from './track';

/**
 * Where a song is in its journey:
 * new → searching → matched (or no-match) → queued → downloading → done, or failed.
 */
export type ItemStatus =
  'new' | 'searching' | 'matched' | 'no-match' | 'queued' | 'downloading' | 'done' | 'failed';

export interface CrateItem {
  id: string;
  track: Track;
  addedAt: number;
  status: ItemStatus;
  /** Search results, best first. */
  candidates: Candidate[];
  /** The video to download. */
  chosen: string | null;
  progress: { stage: ProgressStage; percent: number } | null;
  /** Where the file was saved. */
  path: string | null;
  /** True when the file was already in the folder, so nothing was downloaded. */
  skipped: boolean;
  error: string | null;
  /** A song in the library that this may be another version of, as `Song - Artist`. */
  similarTo?: string;
}

/** Changes the side panel asks the background worker to make. */
export type CrateCommand =
  /** `force` adds songs even if the library already has them. */
  | { action: 'add'; tracks: Track[]; force?: boolean }
  | { action: 'remove'; ids: string[] }
  | { action: 'match'; ids?: string[] }
  | { action: 'choose'; id: string; videoId: string }
  | { action: 'download'; ids?: string[] }
  | { action: 'cancel'; id: string }
  | { action: 'retry'; id: string }
  | { action: 'clearDone' };

export interface AddResult {
  added: number;
  /** Songs already in the crate, or listed twice. */
  duplicates: number;
  /** Songs skipped because the library already has them. */
  owned: number;
  /** Songs added but flagged as possibly another version of one you have. */
  similar: number;
}

export interface DownloadStart {
  queued: number;
  /** Why nothing was queued, such as a missing output folder. */
  problem?: string;
}

export const CRATE_KEY = 'crate';

/** Read the stored crate; anything unusable becomes an empty crate. */
export function readCrate(stored: unknown): CrateItem[] {
  return Array.isArray(stored) ? (stored as CrateItem[]) : [];
}

export function newItem(id: string, track: Track, addedAt: number): CrateItem {
  return {
    id,
    track,
    addedAt,
    status: 'new',
    candidates: [],
    chosen: null,
    progress: null,
    path: null,
    skipped: false,
    error: null,
  };
}

export function chosenCandidate(item: CrateItem): Candidate | undefined {
  return item.candidates.find((candidate) => candidate.videoId === item.chosen);
}

/** Statuses in which the song is busy and can't be changed. */
export function isBusy(item: CrateItem): boolean {
  return item.status === 'searching' || item.status === 'queued' || item.status === 'downloading';
}
