import { PROTOCOL_VERSION } from '../lib/protocol';
import { type HelperStatus } from '../lib/status';

export type Tone = 'pending' | 'ok' | 'warn' | 'bad';

export const INSTALL_GUIDE_URL =
  'https://github.com/hanselomondi/dj-downloader-extension/blob/main/docs/installation.md';

export interface StatusText {
  tone: Tone;
  /** Short label for the header badge and the card title. */
  label: string;
  /** What it means and what to do; absent when all is well. */
  detail?: string;
  /** Whether to point at the installation guide. */
  showGuide?: boolean;
}

/** User-facing words for each helper state. `null` means a check is running. */
export function describeStatus(status: HelperStatus | null): StatusText {
  if (status === null) return { tone: 'pending', label: 'Checking helper…' };
  switch (status.state) {
    case 'connected':
      return status.ffmpegAvailable
        ? { tone: 'ok', label: 'Helper connected' }
        : {
            tone: 'warn',
            label: 'ffmpeg missing',
            detail:
              "The helper can't find ffmpeg, so downloads will fail. Install ffmpeg, then restart Chrome completely.",
            showGuide: true,
          };
    case 'incompatible':
      return describeIncompatible(status.reason, status.protocolVersion);
    case 'not-installed':
      return {
        tone: 'bad',
        label: 'Helper not found',
        detail:
          'Install the CrateDigger helper, run cratedigger-helper install, then restart Chrome completely. The installation guide walks you through it.',
        showGuide: true,
      };
    case 'forbidden':
      return {
        tone: 'bad',
        label: 'Helper blocked',
        detail:
          "The helper is installed but isn't registered for this extension. Run cratedigger-helper install again, then restart Chrome completely.",
        showGuide: true,
      };
    case 'error':
      return {
        tone: 'bad',
        label: 'Helper error',
        detail: `${status.message} Check the helper's log file for details; if it keeps happening, reinstall the helper and restart Chrome.`,
        showGuide: true,
      };
  }
}

function describeIncompatible(
  reason: 'helper-outdated' | 'extension-outdated' | 'invalid',
  theirs: string,
): StatusText {
  const versions = `The extension speaks protocol ${PROTOCOL_VERSION}; the helper speaks ${theirs}.`;
  switch (reason) {
    case 'helper-outdated':
      return {
        tone: 'bad',
        label: 'Helper outdated',
        detail: `${versions} Update the helper to the same release as the extension, run cratedigger-helper install, then restart Chrome completely.`,
        showGuide: true,
      };
    case 'extension-outdated':
      return {
        tone: 'bad',
        label: 'Extension outdated',
        detail: `${versions} Update the extension to the same release as the helper, then reload it in chrome://extensions.`,
        showGuide: true,
      };
    case 'invalid':
      return {
        tone: 'bad',
        label: 'Helper not recognised',
        detail: `${versions} Reinstall both the extension and helper from the same release.`,
        showGuide: true,
      };
  }
}
