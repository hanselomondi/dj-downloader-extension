import { defineConfig } from 'wxt';

/**
 * Public half of the extension signing key. Pinning it keeps the extension ID stable
 * (aoebllkjmoebbillpmigofagijhhcjph) when loaded unpacked, which the helper's
 * Native Messaging manifest needs in `allowed_origins`. It is a public key: safe to commit.
 */
const EXTENSION_PUBLIC_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAx22iAGgMROo62jxQ3bALHprI+Ljw/tK1fILKz4nnTT6IUm6HW1Qtqz1vYq9GXb6kks24UV5keBYyhILuIpsEVodDKoehs3Ob+FDyWGy/sbZy79/EnKDz1V2MU+ZRY0OATLINAv2L0vbcIxLNWABbThiLTFixiz+OGTgIDxpGg7JzsiT9LHMFW3HCeZPD1dwA8gxuYrEOdamjeeLmbqp/6jxs+Jos0ShpPLk5mjs0u60bOoqy5KgSb+9gCSDEohNsGEAGSjpMbxWDPpM1C8rHpW6RvVcbldatlKpXjyexhv4bjau9CJCXQzaEwmumq/jJjQ0gWfRp1ZJh/yEyNmnlzQIDAQAB';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: '.',
  entrypointsDir: 'entrypoints',
  manifest: {
    name: 'CrateDigger',
    description: 'Collect songs while you listen, then download them named and tagged.',
    // `version` comes from package.json (bumped by release-please).
    key: EXTENSION_PUBLIC_KEY,
    permissions: ['sidePanel', 'storage', 'nativeMessaging'],
    action: { default_title: 'Open CrateDigger' },
  },
  zip: {
    artifactTemplate: 'cratedigger-extension-v{{version}}.zip',
  },
});
