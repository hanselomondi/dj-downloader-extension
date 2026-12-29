import { describe, expect, it } from 'vitest';

import { HelperError } from './helper';
import { type Pong } from './protocol';
import { getHelperStatus, statusFromError } from './status';

const PONG: Pong = {
  type: 'pong',
  requestId: 'r',
  helperVersion: '0.1.0',
  protocolVersion: '1.0',
  ytDlpVersion: '2026.12.12',
  ffmpegAvailable: false,
};

describe('getHelperStatus', () => {
  it('reports a connected helper with its versions', async () => {
    await expect(getHelperStatus(() => Promise.resolve(PONG))).resolves.toEqual({
      state: 'connected',
      helperVersion: '0.1.0',
      protocolVersion: '1.0',
      ytDlpVersion: '2026.12.12',
      ffmpegAvailable: false,
    });
  });

  it('reports an incompatible protocol', async () => {
    const pong = { ...PONG, protocolVersion: '2.0' };
    await expect(getHelperStatus(() => Promise.resolve(pong))).resolves.toEqual({
      state: 'incompatible',
      reason: 'extension-outdated',
      helperVersion: '0.1.0',
      protocolVersion: '2.0',
    });
  });

  it('turns a failed ping into a status', async () => {
    const failure = new HelperError('disconnected', 'Specified native messaging host not found.');
    await expect(getHelperStatus(() => Promise.reject(failure))).resolves.toEqual({
      state: 'not-installed',
    });
  });
});

describe('statusFromError', () => {
  it.each([
    ['Specified native messaging host not found.', { state: 'not-installed' }],
    ['Access to the specified native messaging host is forbidden.', { state: 'forbidden' }],
    [
      'Failed to start native messaging host.',
      {
        state: 'error',
        message:
          "The helper is registered but couldn't start. Run cratedigger-helper install again, then restart Chrome completely.",
      },
    ],
    ['Native host has exited.', { state: 'error', message: 'Native host has exited.' }],
  ])('maps a disconnect saying %j', (message, expected) => {
    expect(statusFromError(new HelperError('disconnected', message))).toEqual(expected);
  });

  it('passes other helper errors through', () => {
    expect(statusFromError(new HelperError('timeout', 'slow'))).toEqual({
      state: 'error',
      message: 'slow',
    });
    // Only a disconnect means Chrome couldn't reach the host.
    expect(
      statusFromError(new HelperError('internal', 'Specified native messaging host not found.')),
    ).toMatchObject({ state: 'error' });
  });

  it('handles errors that are not HelperErrors', () => {
    expect(statusFromError(new Error('Could not establish connection.'))).toEqual({
      state: 'error',
      message: 'Could not establish connection.',
    });
    expect(statusFromError('odd')).toEqual({ state: 'error', message: 'odd' });
  });
});
