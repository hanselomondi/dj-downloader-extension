import { describe, expect, it } from 'vitest';

import {
  errorMessage,
  fileName,
  formatDate,
  formatDuration,
  plural,
  previewUrl,
  stageLabel,
} from './format';

describe('format helpers', () => {
  it('formats durations', () => {
    expect(formatDuration(185)).toBe('3:05');
    expect(formatDuration(59.6)).toBe('1:00');
    expect(formatDuration(null)).toBe('');
    expect(formatDuration(undefined)).toBe('');
  });

  it('pluralises', () => {
    expect(plural(1, 'song')).toBe('1 song');
    expect(plural(0, 'song')).toBe('0 songs');
  });

  it('links to YouTube Music', () => {
    expect(previewUrl('TG5nGZOmE-w')).toBe('https://music.youtube.com/watch?v=TG5nGZOmE-w');
  });

  it('labels progress', () => {
    expect(stageLabel('converting', 40)).toBe('Converting 40%');
  });

  it('takes the file name from any path', () => {
    expect(fileName('/music/a.mp3')).toBe('a.mp3');
    expect(fileName('C:\\Music\\b.mp3')).toBe('b.mp3');
    expect(fileName('c.mp3')).toBe('c.mp3');
  });

  it('turns anything thrown into a message', () => {
    expect(errorMessage(new Error('offline'))).toBe('offline');
    expect(errorMessage('odd')).toBe('odd');
  });
});

describe('formatDate', () => {
  it('uses the medium date style of the user locale', () => {
    const when = Date.UTC(2026, 11, 26, 12);
    expect(formatDate(when)).toBe(
      new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(when),
    );
  });
});
