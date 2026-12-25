import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SETTINGS,
  loadSettings,
  outputDirProblem,
  saveSettings,
  SETTINGS_KEY,
  type SettingsStorage,
} from './settings';

function memoryStorage(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  const storage: SettingsStorage = {
    get: (key) => Promise.resolve(key in data ? { [key]: data[key] } : {}),
    set: (items) => {
      Object.assign(data, items);
      return Promise.resolve();
    },
  };
  return { storage, data };
}

describe('loadSettings', () => {
  it('returns the defaults when nothing is saved', async () => {
    await expect(loadSettings(memoryStorage().storage)).resolves.toEqual(DEFAULT_SETTINGS);
  });

  it('returns what was saved', async () => {
    const saved = { outputDir: '~/Music', format: 'mp4', bitrateKbps: 192 };
    const { storage } = memoryStorage({ [SETTINGS_KEY]: saved });
    await expect(loadSettings(storage)).resolves.toEqual(saved);
  });

  it.each([null, 'nope', { outputDir: 7, format: 'flac', bitrateKbps: 999 }])(
    'falls back to defaults for unusable values: %j',
    async (stored) => {
      const { storage } = memoryStorage({ [SETTINGS_KEY]: stored });
      await expect(loadSettings(storage)).resolves.toEqual(DEFAULT_SETTINGS);
    },
  );
});

describe('saveSettings', () => {
  it('stores the settings with the folder trimmed', async () => {
    const { storage, data } = memoryStorage();
    await saveSettings(storage, { outputDir: '  /music  ', format: 'mp3', bitrateKbps: 256 });
    expect(data[SETTINGS_KEY]).toEqual({ outputDir: '/music', format: 'mp3', bitrateKbps: 256 });
  });
});

describe('outputDirProblem', () => {
  it.each([
    '/home/dj/Music',
    '~',
    '~/Music',
    '~\\Music',
    'C:\\Users\\dj\\Music',
    'd:/Music',
    '\\\\nas\\music',
    ' /music ',
  ])('accepts %j', (path) => {
    expect(outputDirProblem(path)).toBeNull();
  });

  it('asks for a folder when empty', () => {
    expect(outputDirProblem('   ')).toBe('Choose the folder your songs are saved in.');
  });

  it.each(['Music', './Music', '~dj/Music', 'C:Music'])('rejects relative path %j', (path) => {
    expect(outputDirProblem(path)).toMatch(/^Use a full path/);
  });
});
