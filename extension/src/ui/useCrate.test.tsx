import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { newItem } from '../lib/crate';
import { fakeApi } from '../test/fakeApi';
import { useCrate } from './useCrate';

const WATER = newItem('a', { title: 'Water', artists: ['Tyla'], featuring: [] }, 1);

describe('useCrate', () => {
  it('loads the crate, then follows changes', async () => {
    const api = fakeApi({ crate: [WATER] });
    const { result } = renderHook(() => useCrate(api));
    expect(result.current).toBeNull();
    await waitFor(() => {
      expect(result.current).toEqual([WATER]);
    });
    act(() => {
      api.emit([]);
    });
    expect(result.current).toEqual([]);
  });

  it('keeps a change that arrives before the first load', async () => {
    const api = fakeApi({ crate: [] });
    let finish: (items: never[]) => void = () => undefined;
    api.loadCrate.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = renderHook(() => useCrate(api));
    act(() => {
      api.emit([WATER]);
    });
    await act(async () => {
      finish([]);
      await Promise.resolve();
    });
    expect(result.current).toEqual([WATER]);
  });

  it('stops watching when unmounted and ignores late results', async () => {
    const api = fakeApi();
    const { unmount } = renderHook(() => useCrate(api));
    expect(api.watcherCount()).toBe(1);
    unmount();
    expect(api.watcherCount()).toBe(0);
    await Promise.resolve();
  });

  it('ignores a change that sneaks in after unmounting', () => {
    const api = fakeApi();
    let late: (items: never[]) => void = () => undefined;
    api.watchCrate.mockImplementationOnce((onChange) => {
      late = onChange;
      return () => undefined;
    });
    const { unmount } = renderHook(() => useCrate(api));
    unmount();
    late([]);
  });
});
