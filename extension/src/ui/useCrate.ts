import { useEffect, useState } from 'react';

import { type CrateItem } from '../lib/crate';
import { type PanelApi } from './api';

/** The crate, kept up to date as the background worker changes it. null while loading. */
export function useCrate(api: PanelApi): CrateItem[] | null {
  const [items, setItems] = useState<CrateItem[] | null>(null);

  useEffect(() => {
    let live = true;
    // Watch before loading, so a change made in between isn't lost.
    const stop = api.watchCrate((next) => {
      if (live) setItems(next);
    });
    void api.loadCrate().then((loaded) => {
      if (live) setItems((current) => current ?? loaded);
    });
    return () => {
      live = false;
      stop();
    };
  }, [api]);

  return items;
}
