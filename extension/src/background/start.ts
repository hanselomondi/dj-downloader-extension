import { HelperConnection, type NativePort } from '../lib/helper';
import { isPanelRequest } from '../lib/messages';
import { HELPER_HOST_NAME } from '../lib/protocol';
import { getHelperStatus } from '../lib/status';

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
}

/** Wire up the background service worker. Returns the helper connection it owns. */
export function startBackground(chromeApi: BackgroundChrome): HelperConnection {
  // Clicking the toolbar icon opens the side panel.
  void chromeApi.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  const helper = new HelperConnection({
    connect: () => chromeApi.runtime.connectNative(HELPER_HOST_NAME),
    lastError: () => chromeApi.runtime.lastError?.message,
  });

  chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chromeApi.runtime.id || !isPanelRequest(message)) return false;
    void getHelperStatus(() => helper.ping()).then(sendResponse);
    return true; // the response is sent asynchronously
  });

  return helper;
}
