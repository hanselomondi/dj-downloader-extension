import { describe, expect, it } from 'vitest';

import { isPanelRequest } from './messages';

describe('isPanelRequest', () => {
  it('recognises a status request', () => {
    expect(isPanelRequest({ kind: 'helperStatus' })).toBe(true);
  });

  it.each([null, undefined, 'helperStatus', {}, { kind: 'other' }])('rejects %j', (message) => {
    expect(isPanelRequest(message)).toBe(false);
  });
});
