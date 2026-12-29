import { useEffect, useId, useState } from 'react';

import { type LibraryEntry, type LibraryPage } from '../lib/library';
import { displayName } from '../lib/track';
import { type PanelApi } from './api';
import { errorMessage, formatDate, plural } from './format';
import { saveTextFile } from './saveTextFile';

export const PAGE_SIZE = 50;
const EXPORT_NAME = 'cratedigger-library.md';

interface Notice {
  tone: 'ok' | 'error';
  text: string;
}

interface HistoryPanelProps {
  api: PanelApi;
  helperReady: boolean;
}

/** Songs you already have: searchable, exportable, and available to download again. */
export function HistoryPanel({ api, helperReady }: HistoryPanelProps) {
  const [text, setText] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [page, setPage] = useState<LibraryPage | null>(null);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [scanning, setScanning] = useState(false);
  const id = useId();

  useEffect(
    () =>
      api.watchLibrary(() => {
        setVersion((current) => current + 1);
      }),
    [api],
  );

  useEffect(() => {
    let live = true;
    api.queryLibrary(text, 0, limit).then(
      (found) => {
        if (live) setPage(found);
      },
      (error: unknown) => {
        if (live)
          setNotice({ tone: 'error', text: `Couldn't load your library: ${errorMessage(error)}` });
      },
    );
    return () => {
      live = false;
    };
  }, [api, text, limit, version]);

  /** Run an action, showing what it reports or why it failed in context. */
  async function run(action: string, work: () => Promise<string>) {
    setNotice(null);
    try {
      setNotice({ tone: 'ok', text: await work() });
    } catch (error) {
      setNotice({ tone: 'error', text: `Couldn't ${action}: ${errorMessage(error)}` });
    }
  }

  async function scan() {
    setScanning(true);
    await run('scan your folder', async () => {
      const { found, added, removed } = await api.scanLibrary();
      const details = [
        `${String(added)} new`,
        ...(removed > 0 ? [`${String(removed)} no longer there`] : []),
      ];
      return `Found ${plural(found, 'song')} in your folder (${details.join(', ')}).`;
    });
    setScanning(false);
  }

  return (
    <div className="history" aria-busy={scanning}>
      <div className="toolbar">
        <button type="button" disabled={!helperReady || scanning} onClick={() => void scan()}>
          {scanning ? 'Scanning…' : 'Scan folder'}
        </button>
        <button
          type="button"
          disabled={!page?.total}
          onClick={() =>
            void run('export your library', async () => {
              saveTextFile(EXPORT_NAME, await api.exportLibrary(text));
              return `Saved the list as ${EXPORT_NAME}.`;
            })
          }
        >
          Export list
        </button>
      </div>
      <label htmlFor={`${id}-search`} className="visually-hidden">
        Search your library
      </label>
      <input
        id={`${id}-search`}
        type="search"
        placeholder="Search your library"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setLimit(PAGE_SIZE);
        }}
      />
      <p role="status" className={notice?.tone === 'error' ? 'error' : 'ok'}>
        {notice?.text}
      </p>
      {page === null ? (
        <p>Loading your library…</p>
      ) : page.total === 0 ? (
        <p className="empty">
          {text.trim()
            ? `No songs match “${text.trim()}”.`
            : 'Nothing here yet. Songs you download appear here, and Scan folder adds the ones already in your output folder.'}
        </p>
      ) : (
        <>
          <p className="hint">
            {text.trim()
              ? `${plural(page.total, 'song')} found.`
              : `${plural(page.total, 'song')} in your library.`}
          </p>
          <ul className="crate" aria-label="Songs in your library">
            {page.entries.map((entry) => (
              <HistoryRow
                key={entry.key}
                entry={entry}
                onRedownload={() =>
                  void run('add the song to your crate', async () => {
                    const { added } = await api.redownload([entry.key]);
                    return added > 0 ? 'Added to your crate.' : "It's already in your crate.";
                  })
                }
                onRemove={() =>
                  void run('remove the song from your history', async () => {
                    await api.removeFromLibrary([entry.key]);
                    return `Removed ${displayName(entry.track)} from your history.`;
                  })
                }
              />
            ))}
          </ul>
          {page.entries.length < page.total && (
            <button
              type="button"
              onClick={() => {
                setLimit(limit + PAGE_SIZE);
              }}
            >
              Show more
            </button>
          )}
        </>
      )}
    </div>
  );
}

interface HistoryRowProps {
  entry: LibraryEntry;
  onRedownload: () => void;
  onRemove: () => void;
}

function HistoryRow({ entry, onRedownload, onRemove }: HistoryRowProps) {
  const name = displayName(entry.track);
  const origin =
    entry.source === 'downloaded' ? `Downloaded ${formatDate(entry.addedAt)}` : 'In your folder';
  return (
    <li className="item">
      <div className="item-head">
        <span className="item-name">{name}</span>
        <button
          type="button"
          className="icon"
          aria-label={`Remove ${name} from history`}
          title="Remove from history"
          onClick={onRemove}
        >
          ×
        </button>
      </div>
      <p className="item-status muted" title={entry.path ?? undefined}>
        {origin}
      </p>
      <div className="item-actions">
        <button type="button" aria-label={`Download again: ${name}`} onClick={onRedownload}>
          Download again
        </button>
      </div>
    </li>
  );
}
