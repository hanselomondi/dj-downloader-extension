import { describe, expect, it, vi } from 'vitest';

import { libraryEntry } from '../lib/library';
import { type CrateService } from './crateService';
import { handleLibraryCommand } from './libraryCommands';
import { type LibraryService } from './libraryService';

const WATER = { title: 'Water', artists: ['Tyla'], featuring: [] };

describe('handleLibraryCommand', () => {
  const entry = libraryEntry(WATER, { source: 'scanned', path: null, videoId: null, addedAt: 1 });
  const library = {
    query: vi.fn(() => Promise.resolve({ entries: [entry], total: 1 })),
    scan: vi.fn(() => Promise.resolve({ found: 1, added: 1, removed: 0 })),
    remove: vi.fn(() => Promise.resolve()),
    exportMarkdown: vi.fn(() => Promise.resolve('- Water - Tyla\n')),
    get: vi.fn(() => Promise.resolve([entry])),
  };
  const crate = {
    add: vi.fn(() => Promise.resolve({ added: 1, duplicates: 0, owned: 0, similar: 0 })),
  };
  const run = (command: Parameters<typeof handleLibraryCommand>[0]) =>
    handleLibraryCommand(
      command,
      library as unknown as LibraryService,
      crate as unknown as CrateService,
    );

  it('passes each command to the right place', async () => {
    await expect(run({ action: 'query', text: 'w', offset: 0, limit: 5 })).resolves.toEqual({
      entries: [entry],
      total: 1,
    });
    expect(library.query).toHaveBeenCalledWith('w', 0, 5);
    await expect(run({ action: 'scan' })).resolves.toEqual({ found: 1, added: 1, removed: 0 });
    await expect(run({ action: 'remove', keys: ['k'] })).resolves.toBeNull();
    expect(library.remove).toHaveBeenCalledWith(['k']);
    await expect(run({ action: 'export', text: '' })).resolves.toBe('- Water - Tyla\n');
    await expect(run({ action: 'redownload', keys: ['water|tyla'] })).resolves.toMatchObject({
      added: 1,
    });
    expect(library.get).toHaveBeenCalledWith(['water|tyla']);
    expect(crate.add).toHaveBeenCalledWith([WATER], true);
  });
});
