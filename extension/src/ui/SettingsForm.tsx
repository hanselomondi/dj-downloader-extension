import { type SyntheticEvent, useEffect, useId, useState } from 'react';

import { type Bitrate, BITRATES } from '../lib/protocol';
import { outputDirProblem, type Settings } from '../lib/settings';
import { type PanelApi } from './api';
import { errorMessage } from './format';

type SaveState = { kind: 'idle' } | { kind: 'saved' } | { kind: 'failed'; message: string };

/** Loads the saved settings, then shows the form. */
export function SettingsForm({ api }: { api: PanelApi }) {
  const [initial, setInitial] = useState<Settings | null>(null);

  useEffect(() => {
    let live = true;
    void api.loadSettings().then((loaded) => {
      if (live) setInitial(loaded);
    });
    return () => {
      live = false;
    };
  }, [api]);

  return initial === null ? (
    <p>Loading settings…</p>
  ) : (
    <SettingsFields api={api} initial={initial} />
  );
}

function SettingsFields({ api, initial }: { api: PanelApi; initial: Settings }) {
  const [settings, setSettings] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const id = useId();

  function update(change: Partial<Settings>) {
    setSettings((current) => ({ ...current, ...change }));
    setSave({ kind: 'idle' });
  }

  async function onSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const found = outputDirProblem(settings.outputDir);
    setProblem(found);
    if (found !== null) return;
    try {
      await api.saveSettings(settings);
      setSave({ kind: 'saved' });
    } catch (error) {
      setSave({ kind: 'failed', message: errorMessage(error) });
    }
  }
  const isMp3 = settings.format === 'mp3';
  return (
    <form className="settings" onSubmit={(event) => void onSubmit(event)} noValidate>
      <label htmlFor={`${id}-dir`}>Output folder</label>
      <input
        id={`${id}-dir`}
        type="text"
        value={settings.outputDir}
        placeholder="~/Music/Crate"
        spellCheck={false}
        aria-invalid={problem !== null}
        aria-describedby={`${id}-dir-hint`}
        onChange={(event) => {
          update({ outputDir: event.target.value });
        }}
      />
      <p id={`${id}-dir-hint`} className={problem ? 'hint error' : 'hint'}>
        {problem ?? 'Full path of an existing folder. Songs are saved here.'}
      </p>

      <label htmlFor={`${id}-format`}>Format</label>
      <select
        id={`${id}-format`}
        value={settings.format}
        onChange={(event) => {
          update({ format: event.target.value === 'mp4' ? 'mp4' : 'mp3' });
        }}
      >
        <option value="mp3">MP3 (audio)</option>
        <option value="mp4">MP4 (video)</option>
      </select>

      <label htmlFor={`${id}-bitrate`}>MP3 quality</label>
      <select
        id={`${id}-bitrate`}
        value={settings.bitrateKbps}
        disabled={!isMp3}
        aria-describedby={isMp3 ? undefined : `${id}-bitrate-hint`}
        onChange={(event) => {
          update({ bitrateKbps: Number(event.target.value) as Bitrate });
        }}
      >
        {BITRATES.map((bitrate) => (
          <option key={bitrate} value={bitrate}>
            {bitrate} kbps
          </option>
        ))}
      </select>
      {!isMp3 && (
        <p id={`${id}-bitrate-hint`} className="hint">
          Only used for MP3.
        </p>
      )}

      <div className="actions">
        <button type="submit">Save</button>
        <span role="status" className={save.kind === 'failed' ? 'error' : undefined}>
          {save.kind === 'saved' && 'Saved'}
          {save.kind === 'failed' && `Couldn't save your settings: ${save.message}`}
        </span>
      </div>
    </form>
  );
}
