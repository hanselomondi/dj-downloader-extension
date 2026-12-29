import { type SyntheticEvent, useId, useState } from 'react';

import { type AddResult } from '../lib/crate';
import { parseSongList, type SkippedLine } from '../lib/parser';
import { type PanelApi } from './api';
import { errorMessage, plural } from './format';

interface Outcome extends AddResult {
  skipped: SkippedLine[];
}

const EXAMPLE = `- Calm Down (feat. Selena Gomez) - Rema, Selena Gomez
- Water - Tyla`;

export function ImportPanel({ api }: { api: PanelApi }) {
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();

  async function onSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const { tracks, skipped } = parseSongList(text);
    setError(null);
    setOutcome(null);
    if (tracks.length === 0 && skipped.length === 0) {
      setError('Paste at least one song, one per line, as Song - Artist.');
      return;
    }
    let result: AddResult = { added: 0, duplicates: 0, owned: 0, similar: 0 };
    if (tracks.length > 0) {
      setBusy(true);
      try {
        result = await api.addTracks(tracks);
      } catch (failure) {
        setError(`Couldn't add songs to your crate: ${errorMessage(failure)}`);
        return;
      } finally {
        setBusy(false);
      }
    }
    setOutcome({ ...result, skipped });
    // Leave only the lines that need fixing.
    setText(skipped.map((line) => line.text).join('\n'));
  }

  return (
    <form className="import" onSubmit={(event) => void onSubmit(event)} noValidate aria-busy={busy}>
      <label htmlFor={`${id}-list`}>Song list</label>
      <p id={`${id}-hint`} className="hint">
        One song per line, as Song - Artist. Markdown bullets and checkboxes are fine.
      </p>
      <textarea
        id={`${id}-list`}
        rows={10}
        value={text}
        placeholder={EXAMPLE}
        spellCheck={false}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      <div className="actions">
        <button type="submit" disabled={busy}>
          Add to crate
        </button>
      </div>
      <div role="status">
        {error && <p className="error">{error}</p>}
        {outcome && <OutcomeSummary outcome={outcome} />}
      </div>
    </form>
  );
}

function OutcomeSummary({ outcome }: { outcome: Outcome }) {
  const { added, duplicates, owned, similar, skipped } = outcome;
  const were = (count: number) => (count === 1 ? 'was' : 'were');
  return (
    <>
      <p>
        {added > 0 ? `Added ${plural(added, 'song')} to your crate.` : 'No new songs added.'}
        {duplicates > 0 && ` ${plural(duplicates, 'song')} ${were(duplicates)} already there.`}
        {owned > 0 &&
          ` Skipped ${plural(owned, 'song')} you already have; find ${owned === 1 ? 'it' : 'them'} in History.`}
      </p>
      {similar > 0 && (
        <p className="warn">
          {plural(similar, 'song')} may be another version of one you have. Check{' '}
          {similar === 1 ? 'it' : 'them'} in the crate.
        </p>
      )}
      {skipped.length > 0 && (
        <>
          <p className="error">
            {plural(skipped.length, 'line')} couldn't be read and{' '}
            {skipped.length === 1 ? 'is' : 'are'} left in the box to fix:
          </p>
          <ul className="skipped">
            {skipped.map((line) => (
              <li key={line.line}>
                Line {line.line}: <q>{line.text}</q>. {line.reason}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
