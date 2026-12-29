import { type LibraryCommand } from '../lib/library';
import { type CrateService } from './crateService';
import { type LibraryService } from './libraryService';

/** Carry out a library command from the side panel. */
export async function handleLibraryCommand(
  command: LibraryCommand,
  library: LibraryService,
  crate: CrateService,
): Promise<unknown> {
  switch (command.action) {
    case 'query':
      return library.query(command.text, command.offset, command.limit);
    case 'scan':
      return library.scan();
    case 'remove':
      await library.remove(command.keys);
      return null;
    case 'export':
      return library.exportMarkdown(command.text);
    case 'redownload': {
      const entries = await library.get(command.keys);
      return crate.add(
        entries.map((entry) => entry.track),
        true,
      );
    }
  }
}
