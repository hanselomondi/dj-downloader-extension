import { type PanelRequest } from '../lib/messages';
import { loadSettings, saveSettings, type Settings, type SettingsStorage } from '../lib/settings';
import { type HelperStatus, statusFromError } from '../lib/status';

/** Everything the side panel needs from the browser; tests pass a fake. */
export interface PanelApi {
  extensionVersion: string;
  getHelperStatus(): Promise<HelperStatus>;
  loadSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<void>;
}

/** The part of the `chrome` namespace the side panel uses. */
export interface PanelChrome {
  runtime: {
    getManifest(): { version: string };
    sendMessage(message: PanelRequest): Promise<unknown>;
  };
  storage: { local: SettingsStorage };
}

export function createPanelApi(chromeApi: PanelChrome): PanelApi {
  return {
    extensionVersion: chromeApi.runtime.getManifest().version,
    async getHelperStatus() {
      try {
        const status = await chromeApi.runtime.sendMessage({ kind: 'helperStatus' });
        // undefined means no listener answered: the background worker failed to start.
        return (status ?? {
          state: 'error',
          message: "The extension's background worker didn't answer. Reload the extension.",
        }) as HelperStatus;
      } catch (error) {
        return statusFromError(error);
      }
    },
    loadSettings: () => loadSettings(chromeApi.storage.local),
    saveSettings: (settings) => saveSettings(chromeApi.storage.local, settings),
  };
}
