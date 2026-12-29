import { useState } from 'react';

import { chosenCandidate, type CrateItem, isBusy } from '../lib/crate';
import { type Candidate, isConfident } from '../lib/matching';
import { displayName } from '../lib/track';
import { type PanelApi } from './api';
import { fileName, formatDuration, previewUrl, stageLabel } from './format';

interface CrateRowProps {
  item: CrateItem;
  api: PanelApi;
  helperReady: boolean;
  /** Run a crate change, reporting any failure in the context of `action`. */
  run: (action: string, change: () => Promise<unknown>) => void;
}

export function CrateRow({ item, api, helperReady, run }: CrateRowProps) {
  const [picking, setPicking] = useState(false);
  const name = displayName(item.track);
  const match = chosenCandidate(item);
  const busy = isBusy(item);
  const canPick = !busy && item.status !== 'done' && item.candidates.length > 1;

  return (
    <li className={`item status-${item.status}`}>
      <div className="item-head">
        <span className="item-name">{name}</span>
        {!busy && (
          <button
            type="button"
            className="icon"
            aria-label={`Remove ${name}`}
            title="Remove from crate"
            onClick={() => {
              run(`remove ${name}`, () => api.updateCrate({ action: 'remove', ids: [item.id] }));
            }}
          >
            ×
          </button>
        )}
      </div>
      {item.similarTo && item.status !== 'done' && (
        <p className="item-status warn">You may already have this: {item.similarTo}</p>
      )}
      {match && item.status !== 'done' && <MatchSummary candidate={match} />}
      <StatusLine item={item} match={match} />
      <div className="item-actions">
        {canPick && (
          <button
            type="button"
            aria-expanded={picking}
            aria-label={picking ? `Keep this match for ${name}` : `Change match for ${name}`}
            onClick={() => {
              setPicking(!picking);
            }}
          >
            {picking ? 'Keep this match' : 'Change match'}
          </button>
        )}
        {(item.status === 'failed' || item.status === 'no-match') && (
          <button
            type="button"
            disabled={!helperReady}
            aria-label={`Try again for ${name}`}
            onClick={() => {
              run(`try again for ${name}`, () => api.updateCrate({ action: 'retry', id: item.id }));
            }}
          >
            Try again
          </button>
        )}
        {(item.status === 'queued' || item.status === 'downloading') && (
          <button
            type="button"
            aria-label={`Cancel download for ${name}`}
            onClick={() => {
              run(`cancel the download for ${name}`, () =>
                api.updateCrate({ action: 'cancel', id: item.id }),
              );
            }}
          >
            Cancel
          </button>
        )}
      </div>
      {canPick && picking && (
        <CandidatePicker
          item={item}
          name={name}
          onChoose={(videoId) => {
            setPicking(false);
            run(`change the match for ${name}`, () =>
              api.updateCrate({ action: 'choose', id: item.id, videoId }),
            );
          }}
        />
      )}
    </li>
  );
}

function MatchSummary({ candidate }: { candidate: Candidate }) {
  return (
    <div className="match">
      {candidate.thumbnailUrl && <img src={candidate.thumbnailUrl} alt="" width={40} height={40} />}
      <div>
        <CandidateText candidate={candidate} />{' '}
        <a
          href={previewUrl(candidate.videoId)}
          target="_blank"
          rel="noreferrer"
          aria-label={listenLabel(candidate)}
        >
          Listen
        </a>
      </div>
    </div>
  );
}

function listenLabel(candidate: Candidate): string {
  const by = candidate.artists.length > 0 ? ` by ${candidate.artists.join(', ')}` : '';
  return `Listen to ${candidate.title}${by} on YouTube Music`;
}

function CandidateText({ candidate }: { candidate: Candidate }) {
  const details = [
    candidate.artists.join(', '),
    formatDuration(candidate.durationSec),
    candidate.kind === 'video' ? 'video' : '',
  ].filter(Boolean);
  return (
    <span>
      {candidate.title}
      <span className="muted"> · {details.join(' · ')}</span>
    </span>
  );
}

function StatusLine({ item, match }: { item: CrateItem; match: Candidate | undefined }) {
  switch (item.status) {
    case 'new':
      return <p className="item-status">Not matched yet.</p>;
    case 'searching':
      return <p className="item-status">Searching YouTube Music…</p>;
    case 'matched':
      return isConfident(match) ? (
        <p className="item-status">Ready to download.</p>
      ) : (
        <p className="item-status warn">
          Not sure this is the right recording. Listen to check it.
        </p>
      );
    case 'no-match':
      return <p className="item-status warn">No match found on YouTube Music.</p>;
    case 'queued':
      return <p className="item-status">Waiting to download…</p>;
    case 'downloading': {
      const progress = item.progress ?? { stage: 'downloading', percent: 0 };
      const label = stageLabel(progress.stage, progress.percent);
      return (
        <p className="item-status">
          <progress max={100} value={progress.percent} aria-label={label} /> {label}
        </p>
      );
    }
    case 'done':
      return (
        <p className="item-status ok" title={item.path ?? undefined}>
          {item.skipped ? 'Already in your folder' : 'Saved'}
          {item.path && `: ${fileName(item.path)}`}
        </p>
      );
    case 'failed':
      return <p className="item-status error">{item.error}</p>;
  }
}

function CandidatePicker({
  item,
  name,
  onChoose,
}: {
  item: CrateItem;
  name: string;
  onChoose: (videoId: string) => void;
}) {
  return (
    <fieldset className="picker">
      <legend>Matches for {name}</legend>
      {item.candidates.map((candidate) => (
        <div key={candidate.videoId} className="picker-option">
          <label>
            <input
              type="radio"
              name={`match-${item.id}`}
              value={candidate.videoId}
              checked={candidate.videoId === item.chosen}
              onChange={() => {
                onChoose(candidate.videoId);
              }}
            />
            <CandidateText candidate={candidate} />
          </label>{' '}
          <a
            href={previewUrl(candidate.videoId)}
            target="_blank"
            rel="noreferrer"
            aria-label={listenLabel(candidate)}
          >
            Listen
          </a>
        </div>
      ))}
    </fieldset>
  );
}
