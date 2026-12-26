import { CRATE_KEY, type CrateItem } from '../lib/crate';
import { HelperConnection, type NativePort } from '../lib/helper';
import { isPanelRequest, type PanelFailure } from '../lib/messages';
import { LIBRARY_VERSION_KEY } from '../lib/library';
import { HELPER_HOST_NAME } from '../lib/protocol';
import { loadSettings, type SettingsStorage } from '../lib/settings';
import { getHelperStatus } from '../lib/status';
import { CrateService } from './crateService';
import { handleLibraryCommand } from './libraryCommands';
import { LibraryService } from './libraryService';
import { IdbLibraryStore } from './libraryStore';
import { songStates } from './songStates';

/** The part of the `chrome` namespace the background service worker uses. */
export interface BackgroundChrome {
  runtime: {
    id: string;
    lastError?: { message?: string } | undefined;
    connectNative(application: string): NativePort;
    onMessage: {
      addListener(
        callback: (
          message: unknown,
          sender: { id?: string | undefined },
          sendResponse: (response: unknown) => void,
        ) => boolean,
      ): void;
    };
  };
  sidePanel: { setPanelBehavior(behavior: { openPanelOnActionClick: boolean }): Promise<void> };
  storage: { local: SettingsStorage };
}

export interface Background {
  helper: HelperConnection;
  crate: CrateService;
  library: LibraryService;
  /** Resolves once the stored crate is loaded. */
  ready: Promise<void>;
}

/** Wire up the background service worker. */
export function startBackground(chromeApi: BackgroundChrome, indexedDb: IDBFactory): Background {
  // Clicking the toolbar icon opens the side panel.
  void chromeApi.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  const storage = chromeApi.storage.local;
  const helper = new HelperConnection({
    connect: () => chromeApi.runtime.connectNative(HELPER_HOST_NAME),
    lastError: () => chromeApi.runtime.lastError?.message,
  });
  // Bumped on every library change; the side panel watches it to know when to refresh.
  let libraryVersion = Date.now();
  const library = new LibraryService({
    store: new IdbLibraryStore(indexedDb),
    scan: (outputDir) => helper.scan(outputDir),
    loadSettings: () => loadSettings(storage),
    onChange: () => {
      void storage.set({ [LIBRARY_VERSION_KEY]: ++libraryVersion });
    },
  });
  const crate = new CrateService({
    helper,
    library,
    store: {
      load: async () => (await storage.get(CRATE_KEY))[CRATE_KEY],
      save: (items: CrateItem[]) => storage.set({ [CRATE_KEY]: items }),
    },
    loadSettings: () => loadSettings(storage),
  });
  const ready = crate.init();

  chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chromeApi.runtime.id || !isPanelRequest(message)) return false;
    let reply: Promise<unknown>;
    switch (message.kind) {
      case 'helperStatus':
        reply = getHelperStatus(() => helper.ping());
        break;
      case 'crate':
        reply = ready.then(() => crate.handle(message.command));
        break;
      case 'library':
        reply = ready.then(() => handleLibraryCommand(message.command, library, crate));
        break;
      case 'songStates':
        reply = ready.then(() => songStates(message.tracks, crate.list(), library));
        break;
    }
    reply.then(sendResponse, (error: unknown) => {
      const failure: PanelFailure = {
        error: error instanceof Error ? error.message : String(error),
      };
      sendResponse(failure);
    });
    return true; // the response is sent asynchronously
  });

  return { helper, crate, library, ready };
}
