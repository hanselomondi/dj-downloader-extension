/**
 * Version of the message protocol spoken between the extension and the local helper.
 * Bump MAJOR for breaking changes; the helper reports its own version in reply to `ping`.
 * See docs/protocol.md.
 */
export const PROTOCOL_VERSION = '1.0';

export type Compatibility = 'compatible' | 'helper-outdated' | 'extension-outdated' | 'invalid';

/** Compare the helper's protocol version against ours. Only the MAJOR part must match. */
export function checkCompatibility(
  helperVersion: string,
  ours: string = PROTOCOL_VERSION,
): Compatibility {
  const helperMajor = parseMajor(helperVersion);
  const ourMajor = parseMajor(ours);
  if (helperMajor === null || ourMajor === null) return 'invalid';
  if (helperMajor === ourMajor) return 'compatible';
  return helperMajor < ourMajor ? 'helper-outdated' : 'extension-outdated';
}

function parseMajor(version: string): number | null {
  const match = /^(\d+)\.\d+$/.exec(version.trim());
  return match ? Number(match[1]) : null;
}
