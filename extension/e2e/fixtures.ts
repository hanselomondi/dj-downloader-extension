import { type BrowserContext, chromium, test as base } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION_PATH = path.resolve(HERE, '../.output/chrome-mv3');
const FAKE_HELPER = path.join(HERE, 'fake-helper.js');
const HOST_NAME = 'com.cratedigger.helper';
const PINNED_EXTENSION_ID = 'aoebllkjmoebbillpmigofagijhhcjph';

/** How the fake helper behaves; `missing` registers no helper at all. */
export type HelperScenario = 'ok' | 'no-ffmpeg' | 'outdated' | 'crash' | 'missing';

interface ExtensionFixtures {
  context: BrowserContext;
  extensionId: string;
  /** Register the fake helper (again) while the browser runs, as `cratedigger-helper install` would. */
  installHelper: (scenario: Exclude<HelperScenario, 'missing'>) => void;
}

interface ExtensionOptions {
  helper: HelperScenario;
}

/**
 * Register the fake helper in the profile. Chromium on Linux reads per-user Native
 * Messaging manifests from `<user-data-dir>/NativeMessagingHosts`, so the test never
 * touches the real browser's settings.
 */
function registerFakeHelper(userDataDir: string, scenario: Exclude<HelperScenario, 'missing'>) {
  const launcher = path.join(userDataDir, 'fake-helper.sh');
  fs.writeFileSync(
    launcher,
    `#!/bin/sh\nFAKE_HELPER_SCENARIO=${scenario} exec "${process.execPath}" "${FAKE_HELPER}" "$@"\n`,
    { mode: 0o755 },
  );
  const hosts = path.join(userDataDir, 'NativeMessagingHosts');
  fs.mkdirSync(hosts, { recursive: true });
  fs.writeFileSync(
    path.join(hosts, `${HOST_NAME}.json`),
    JSON.stringify({
      name: HOST_NAME,
      description: 'CrateDigger fake helper for E2E tests',
      path: launcher,
      type: 'stdio',
      allowed_origins: [`chrome-extension://${PINNED_EXTENSION_ID}/`],
    }),
  );
}

/** Launches Chromium with the built extension loaded. Run `pnpm build` first. */
export const test = base.extend<ExtensionFixtures & ExtensionOptions & { userDataDir: string }>({
  helper: ['ok', { option: true }],
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures require the destructuring.
  userDataDir: async ({}, use) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cratedigger-e2e-'));
    await use(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  },
  context: async ({ userDataDir, helper }, use) => {
    if (helper !== 'missing') registerFakeHelper(userDataDir, helper);
    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium', // new headless mode, which supports extensions
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(new URL(worker.url()).host);
  },
  installHelper: async ({ userDataDir }, use) => {
    await use((scenario) => {
      registerFakeHelper(userDataDir, scenario);
    });
  },
});

export const expect = test.expect;
