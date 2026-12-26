import { useState } from 'react';

import { type CrateItem } from '../lib/crate';
import { type PanelApi } from './api';
import { CrateRow } from './CrateRow';
import { plural } from './format';

interface CratePanelProps {
  items: CrateItem[] | null;
  api: PanelApi;
  helperReady: boolean;
  onImport: () => void;
}

export function CratePanel({ items, api, helperReady, onImport }: CratePanelProps) {
  const [notice, setNotice] = useState<string | null>(null);

  if (items === null) return <p>Loading your crate…</p>;
  if (items.length === 0) {
    return (
      <div className="empty">
        <p>Your crate is empty. Add songs from Spotify or import a Markdown list.</p>
        <button type="button" onClick={onImport}>
          Import songs
        </button>
      </div>
    );
  }

  function run(change: () => Promise<unknown>) {
    setNotice(null);
    change().catch((error: unknown) => {
      setNotice(`Something went wrong: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  const count = (...statuses: CrateItem['status'][]) =>
    items.filter((item) => statuses.includes(item.status)).length;
  const unmatched = count('new');
  const ready = count('matched');
  const finished = count('done');
  const working = count('searching', 'queued', 'downloading');

  return (
    <>
      <div className="toolbar">
        <button
          type="button"
          disabled={!helperReady || unmatched === 0}
          onClick={() => {
            run(() => api.updateCrate({ action: 'match' }));
          }}
        >
          Find matches{unmatched > 0 && ` (${String(unmatched)})`}
        </button>
        <button
          type="button"
          className="primary"
          disabled={!helperReady || ready === 0}
          onClick={() => {
            run(async () => {
              const { problem } = await api.startDownloads();
              if (problem) setNotice(problem);
            });
          }}
        >
          Download all{ready > 0 && ` (${String(ready)})`}
        </button>
        {finished > 0 && (
          <button
            type="button"
            onClick={() => {
              run(() => api.updateCrate({ action: 'clearDone' }));
            }}
          >
            Clear finished ({finished})
          </button>
        )}
      </div>
      <p className="hint">
        {plural(items.length, 'song')}
        {working > 0 && `, ${String(working)} in progress`}.
        {!helperReady && ' Connect the helper in Settings to find and download songs.'}
      </p>
      <p role="status" className="error">
        {notice}
      </p>
      <ul className="crate" aria-label="Songs in your crate">
        {items.map((item) => (
          <CrateRow key={item.id} item={item} api={api} helperReady={helperReady} run={run} />
        ))}
      </ul>
    </>
  );
}
