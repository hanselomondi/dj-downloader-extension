import { type CrateCommand } from './crate';
import { type LibraryCommand } from './library';
import { type Track } from './track';

/**
 * Messages the side panel and the Spotify content script send to the background worker.
 * `songStates` answers with one `SongState` per track, in order.
 */
export type PanelRequest =
  | { kind: 'helperStatus' }
  | { kind: 'crate'; command: CrateCommand }
  | { kind: 'library'; command: LibraryCommand }
  | { kind: 'songStates'; tracks: Track[] };

/** Whether a song still needs adding, waits in the crate, or is already in the library. */
export type SongState = 'new' | 'in-crate' | 'owned';

/** Sent back when the background worker couldn't carry out a request. */
export interface PanelFailure {
  error: string;
}

export function isPanelRequest(message: unknown): message is PanelRequest {
  if (typeof message !== 'object' || message === null) return false;
  const request = message as Record<string, unknown>;
  if (request.kind === 'helperStatus') return true;
  if (request.kind === 'songStates') return Array.isArray(request.tracks);
  const command = request.command;
  return (
    (request.kind === 'crate' || request.kind === 'library') &&
    typeof command === 'object' &&
    command !== null &&
    typeof (command as Record<string, unknown>).action === 'string'
  );
}

export function isPanelFailure(response: unknown): response is PanelFailure {
  return (
    typeof response === 'object' &&
    response !== null &&
    typeof (response as Record<string, unknown>).error === 'string'
  );
}
