import { useEffect, useId, useRef, useState } from 'react';

import { chosenCandidate, type CrateItem } from '../lib/crate';
import { isConfident } from '../lib/matching';
import { type PanelApi } from './api';
import { CrateRow } from './CrateRow';
import { errorMessage, plural } from './format';

interface CratePanelProps {
  items: CrateItem[] | null;
  api: PanelApi;
  helperReady: boolean;
  onImport: () => void;
}

export function CratePanel({ items, api, helperReady, onImport }: CratePanelProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const promptId = useId();

  // Move focus into the question when it appears, so keyboard users land on the choices.
  useEffect(() => {
    if (confirming) firstChoice.current?.focus();
  }, [confirming]);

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

  function run(action: string, change: () => Promise<unknown>) {
    setNotice(null);
    change().catch((error: unknown) => {
      setNotice(`Couldn't ${action}: ${errorMessage(error)}`);
    });
  }

  const count = (...statuses: CrateItem['status'][]) =>
    items.filter((item) => statuses.includes(item.status)).length;
  const unmatched = count('new');
  const matched = items.filter((item) => item.status === 'matched');
  const ready = matched.length;
  const confident = matched.filter((item) => isConfident(chosenCandidate(item)));
  const uncertain = ready - confident.length;

  function startDownloads(ids?: string[]) {
    setConfirming(false);
    run('start the downloads', async () => {
      const { problem } = await api.startDownloads(ids);
      if (problem) setNotice(problem);
    });
  }
  const finished = count('done');
  const working = count('searching', 'queued', 'downloading');

  return (
    <>
      <div className="toolbar">
        <button
          type="button"
          disabled={!helperReady || unmatched === 0}
          onClick={() => {
            run('find matches', () => api.updateCrate({ action: 'match' }));
          }}
        >
          Find matches{unmatched > 0 && ` (${String(unmatched)})`}
        </button>
        <button
          type="button"
          className="primary"
          disabled={!helperReady || ready === 0}
          aria-expanded={uncertain > 0 ? confirming : undefined}
          onClick={() => {
            if (uncertain > 0) setConfirming(true);
            else startDownloads();
          }}
        >
          Download all{ready > 0 && ` (${String(ready)})`}
        </button>
        {finished > 0 && (
          <button
            type="button"
            onClick={() => {
              run('clear finished songs', () => api.updateCrate({ action: 'clearDone' }));
            }}
          >
            Clear finished ({finished})
          </button>
        )}
      </div>
      {confirming && uncertain > 0 && (
        <div className="confirm" role="group" aria-labelledby={promptId}>
          <p id={promptId}>
            {uncertain === ready
              ? `${uncertain === 1 ? 'The match' : `All ${String(ready)} matches`} may be the wrong recording.`
              : `${String(uncertain)} of ${String(ready)} matches may be the wrong recording.`}{' '}
            Listen to check them, or choose what to download.
          </p>
          <div className="actions">
            <button
              ref={firstChoice}
              type="button"
              className="primary"
              onClick={() => {
                startDownloads();
              }}
            >
              Download all {ready}
            </button>
            {confident.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  startDownloads(confident.map((item) => item.id));
                }}
              >
                Skip uncertain, download {confident.length}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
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
