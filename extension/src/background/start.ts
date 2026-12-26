import { CRATE_KEY, type CrateItem } from '../lib/crate';
import { HelperConnection, type NativePort } from '../lib/helper';
import { isPanelRequest, type PanelFailure } from '../lib/messages';
import { HELPER_HOST_NAME } from '../lib/protocol';
import { loadSettings, type SettingsStorage } from '../lib/settings';
import { getHelperStatus } from '../lib/status';
import { CrateService } from './crateService';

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
  /** Resolves once the stored crate is loaded. */
  ready: Promise<void>;
}

/** Wire up the background service worker. */
export function startBackground(chromeApi: BackgroundChrome): Background {
  // Clicking the toolbar icon opens the side panel.
  void chromeApi.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  const storage = chromeApi.storage.local;
  const helper = new HelperConnection({
    connect: () => chromeApi.runtime.connectNative(HELPER_HOST_NAME),
    lastError: () => chromeApi.runtime.lastError?.message,
  });
  const crate = new CrateService({
    helper,
    store: {
      load: async () => (await storage.get(CRATE_KEY))[CRATE_KEY],
      save: (items: CrateItem[]) => storage.set({ [CRATE_KEY]: items }),
    },
    loadSettings: () => loadSettings(storage),
  });
  const ready = crate.init();

  chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chromeApi.runtime.id || !isPanelRequest(message)) return false;
    const reply: Promise<unknown> =
      message.kind === 'helperStatus'
        ? getHelperStatus(() => helper.ping())
        : ready.then(() => crate.handle(message.command));
    reply.then(sendResponse, (error: unknown) => {
      const failure: PanelFailure = {
        error: error instanceof Error ? error.message : String(error),
      };
      sendResponse(failure);
    });
    return true; // the response is sent asynchronously
  });

  return { helper, crate, ready };
}
