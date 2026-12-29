import { describe, expect, it } from 'vitest';

import { type HelperStatus } from '../lib/status';
import { CONNECTED } from '../test/fakeApi';
import { describeStatus } from './helperStatusText';

describe('describeStatus', () => {
  it('shows a check in progress', () => {
    expect(describeStatus(null)).toEqual({ tone: 'pending', label: 'Checking helper…' });
  });

  it('is quiet when all is well', () => {
    expect(describeStatus(CONNECTED)).toEqual({ tone: 'ok', label: 'Helper connected' });
  });

  it.each<[HelperStatus, string, RegExp]>([
    [{ ...CONNECTED, ffmpegAvailable: false }, 'ffmpeg missing', /Install ffmpeg/],
    [{ state: 'not-installed' }, 'Helper not found', /cratedigger-helper install/],
    [{ state: 'forbidden' }, 'Helper blocked', /isn't registered for this extension/],
    [
      { state: 'error', message: 'Native host has exited.' },
      'Helper error',
      /^Native host has exited\. .*log file/,
    ],
    [
      {
        state: 'incompatible',
        reason: 'helper-outdated',
        helperVersion: '0.1.0',
        protocolVersion: '0.9',
      },
      'Helper outdated',
      /protocol 1\.0; the helper speaks 0\.9\. Update the helper/,
    ],
    [
      {
        state: 'incompatible',
        reason: 'extension-outdated',
        helperVersion: '2.0.0',
        protocolVersion: '2.0',
      },
      'Extension outdated',
      /Update the extension/,
    ],
    [
      { state: 'incompatible', reason: 'invalid', helperVersion: '?', protocolVersion: 'x' },
      'Helper not recognised',
      /Reinstall both/,
    ],
  ])('explains %j', (status, label, detail) => {
    const text = describeStatus(status);
    expect(text.label).toBe(label);
    expect(text.detail).toMatch(detail);
    expect(text.showGuide).toBe(true);
    expect(text.tone).toBe(label === 'ffmpeg missing' ? 'warn' : 'bad');
  });
});
