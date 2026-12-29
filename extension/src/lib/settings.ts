import { type Bitrate, BITRATES, type MediaFormat } from './protocol';

export interface Settings {
  /** Absolute path of an existing folder; a leading `~` is expanded by the helper. */
  outputDir: string;
  format: MediaFormat;
  /** MP3 only. */
  bitrateKbps: Bitrate;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  outputDir: '',
  format: 'mp3',
  bitrateKbps: 320,
};

/** The part of `chrome.storage.StorageArea` settings use. */
export interface SettingsStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export const SETTINGS_KEY = 'settings';

/** Read saved settings. Missing or unusable values fall back to the defaults. */
export async function loadSettings(storage: SettingsStorage): Promise<Settings> {
  const stored = (await storage.get(SETTINGS_KEY))[SETTINGS_KEY];
  const saved =
    typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  return {
    outputDir: typeof saved.outputDir === 'string' ? saved.outputDir : DEFAULT_SETTINGS.outputDir,
    format:
      saved.format === 'mp3' || saved.format === 'mp4' ? saved.format : DEFAULT_SETTINGS.format,
    bitrateKbps: BITRATES.includes(saved.bitrateKbps as Bitrate)
      ? (saved.bitrateKbps as Bitrate)
      : DEFAULT_SETTINGS.bitrateKbps,
  };
}

export async function saveSettings(storage: SettingsStorage, settings: Settings): Promise<void> {
  await storage.set({ [SETTINGS_KEY]: { ...settings, outputDir: settings.outputDir.trim() } });
}

/**
 * Explain what is wrong with an output folder, or return null if it looks usable. Whether
 * the folder exists is only known to the helper, which reports `not_found`.
 */
export function outputDirProblem(outputDir: string): string | null {
  const path = outputDir.trim();
  if (path === '') return 'Choose the folder your songs are saved in.';
  const absolute =
    path.startsWith('/') || // Linux and macOS
    path === '~' ||
    path.startsWith('~/') ||
    path.startsWith('~\\') ||
    /^[A-Za-z]:[\\/]/.test(path) || // C:\Users\…
    path.startsWith('\\\\'); // \\server\share
  return absolute
    ? null
    : 'Use a full path, such as ~/Music/Crate or C:\\Users\\you\\Music\\Crate.';
}
