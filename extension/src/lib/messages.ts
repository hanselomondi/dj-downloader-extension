import { type CrateCommand } from './crate';
import { type LibraryCommand } from './library';

/** Messages the side panel sends to the background service worker. */
export type PanelRequest =
  | { kind: 'helperStatus' }
  | { kind: 'crate'; command: CrateCommand }
  | { kind: 'library'; command: LibraryCommand };

/** Sent back when the background worker couldn't carry out a request. */
export interface PanelFailure {
  error: string;
}

export function isPanelRequest(message: unknown): message is PanelRequest {
  if (typeof message !== 'object' || message === null) return false;
  const request = message as Record<string, unknown>;
  if (request.kind === 'helperStatus') return true;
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
