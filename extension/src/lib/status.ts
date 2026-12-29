import { HelperError } from './helper';
import { checkCompatibility, type Pong } from './protocol';

interface Versions {
  helperVersion: string;
  protocolVersion: string;
}

/** What the side panel shows about the helper. */
export type HelperStatus =
  | ({ state: 'connected'; ytDlpVersion: string; ffmpegAvailable: boolean } & Versions)
  | ({
      state: 'incompatible';
      reason: 'helper-outdated' | 'extension-outdated' | 'invalid';
    } & Versions)
  | { state: 'not-installed' }
  | { state: 'forbidden' }
  | { state: 'error'; message: string };

/** Chrome's `lastError` texts for a port that could not reach the host. */
const NOT_FOUND = 'Specified native messaging host not found.';
const FORBIDDEN = 'Access to the specified native messaging host is forbidden.';
const FAILED_TO_START = 'Failed to start native messaging host.';

export async function getHelperStatus(ping: () => Promise<Pong>): Promise<HelperStatus> {
  let pong: Pong;
  try {
    pong = await ping();
  } catch (error) {
    return statusFromError(error);
  }
  const versions = { helperVersion: pong.helperVersion, protocolVersion: pong.protocolVersion };
  const compatibility = checkCompatibility(pong.protocolVersion);
  if (compatibility !== 'compatible') {
    return { state: 'incompatible', reason: compatibility, ...versions };
  }
  return {
    state: 'connected',
    ...versions,
    ytDlpVersion: pong.ytDlpVersion,
    ffmpegAvailable: pong.ffmpegAvailable,
  };
}

export function statusFromError(error: unknown): HelperStatus {
  if (!(error instanceof HelperError)) {
    return { state: 'error', message: error instanceof Error ? error.message : String(error) };
  }
  if (error.code === 'disconnected') {
    if (error.message === NOT_FOUND) return { state: 'not-installed' };
    if (error.message === FORBIDDEN) return { state: 'forbidden' };
    if (error.message === FAILED_TO_START) {
      return {
        state: 'error',
        message:
          "The helper is registered but couldn't start. Run cratedigger-helper install again, then restart Chrome completely.",
      };
    }
  }
  return { state: 'error', message: error.message };
}
