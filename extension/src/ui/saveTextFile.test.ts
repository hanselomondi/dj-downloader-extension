import { afterEach, describe, expect, it, vi } from 'vitest';

import { saveTextFile } from './saveTextFile';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('saveTextFile', () => {
  it('downloads the text through a temporary link', async () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:fake');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe('list.md');
      expect(this.getAttribute('href')).toBe('blob:fake');
    });

    saveTextFile('list.md', '- Water - Tyla\n');
    expect(click).toHaveBeenCalled();
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob?.type).toBe('text/markdown');
    await expect(blob?.text()).resolves.toBe('- Water - Tyla\n');
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake');
  });
});
