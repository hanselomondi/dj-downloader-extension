import { describe, expect, it } from 'vitest';

import { checkCompatibility, parseHelperMessage, PROTOCOL_VERSION } from './protocol';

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

  it.each([null, 1, undefined])('rejects a non-string version %j', (bad) => {
    expect(checkCompatibility(bad)).toBe('invalid');
  });

  it('rejects a malformed local version', () => {
    expect(checkCompatibility('1.0', 'nope')).toBe('invalid');
  });

  it('tolerates surrounding whitespace', () => {
    expect(checkCompatibility(' 1.0 ')).toBe('compatible');
  });
});

describe('parseHelperMessage', () => {
  it('accepts a reply routed by requestId', () => {
    const pong = { type: 'pong', requestId: 'r1', protocolVersion: '1.0' };
    expect(parseHelperMessage(pong)).toBe(pong);
  });

  it('accepts progress routed by jobId', () => {
    const progress = { type: 'progress', jobId: 'j1', stage: 'downloading', percent: 3 };
    expect(parseHelperMessage(progress)).toBe(progress);
  });

  it('accepts an error without a request', () => {
    const error = { type: 'error', requestId: null, code: 'invalid_request', message: 'bad frame' };
    expect(parseHelperMessage(error)).toBe(error);
  });

  it.each([
    null,
    'pong',
    42,
    {},
    { type: 7, requestId: 'r1' },
    { type: 'surprise', requestId: 'r1' },
    { type: 'pong' },
    { type: 'pong', requestId: null },
    { type: 'progress', requestId: 'r1' },
  ])('drops a message it cannot route: %j', (raw) => {
    expect(parseHelperMessage(raw)).toBeNull();
  });
});
