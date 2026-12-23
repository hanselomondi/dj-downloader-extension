import { describe, expect, it } from 'vitest';

import { checkCompatibility, PROTOCOL_VERSION } from './protocol';

describe('checkCompatibility', () => {
  it('accepts the same major version', () => {
    expect(checkCompatibility(PROTOCOL_VERSION)).toBe('compatible');
    expect(checkCompatibility('1.7', '1.0')).toBe('compatible');
  });

  it('reports an outdated helper', () => {
    expect(checkCompatibility('1.3', '2.0')).toBe('helper-outdated');
  });

  it('reports an outdated extension', () => {
    expect(checkCompatibility('3.0', '2.1')).toBe('extension-outdated');
  });

  it.each(['', 'abc', '1', '1.0.0', 'v1.0'])('rejects malformed version %j', (bad) => {
    expect(checkCompatibility(bad)).toBe('invalid');
  });

  it('rejects a malformed local version', () => {
    expect(checkCompatibility('1.0', 'nope')).toBe('invalid');
  });

  it('tolerates surrounding whitespace', () => {
    expect(checkCompatibility(' 1.0 ')).toBe('compatible');
  });
});
