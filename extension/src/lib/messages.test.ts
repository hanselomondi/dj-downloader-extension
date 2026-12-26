import { describe, expect, it } from 'vitest';

import { isPanelFailure, isPanelRequest } from './messages';

describe('isPanelRequest', () => {
  it.each([
    { kind: 'helperStatus' },
    { kind: 'crate', command: { action: 'clearDone' } },
    { kind: 'library', command: { action: 'scan' } },
    { kind: 'songStates', tracks: [] },
  ])('recognises %j', (message) => {
    expect(isPanelRequest(message)).toBe(true);
  });

  it.each([
    null,
    undefined,
    'helperStatus',
    {},
    { kind: 'other' },
    { kind: 'crate' },
    { kind: 'crate', command: null },
    { kind: 'crate', command: 'clearDone' },
    { kind: 'crate', command: { action: 7 } },
    { kind: 'songStates' },
  ])('rejects %j', (message) => {
    expect(isPanelRequest(message)).toBe(false);
  });
});

describe('isPanelFailure', () => {
  it('recognises a failure', () => {
    expect(isPanelFailure({ error: 'broken' })).toBe(true);
  });

  it.each([null, undefined, { added: 1 }, { error: 1 }])('rejects %j', (response) => {
    expect(isPanelFailure(response)).toBe(false);
  });
});
