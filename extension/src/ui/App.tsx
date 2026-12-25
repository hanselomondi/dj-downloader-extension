import { useCallback, useEffect, useState } from 'react';

import { type HelperStatus } from '../lib/status';
import { type PanelApi } from './api';
import { HelperStatusCard } from './HelperStatusCard';
import { describeStatus } from './helperStatusText';
import { SettingsForm } from './SettingsForm';
import { type TabDefinition, Tabs } from './Tabs';

type TabId = 'crate' | 'settings';

export function App({ api }: { api: PanelApi }) {
  const [tab, setTab] = useState<TabId>('crate');
  const [status, setStatus] = useState<HelperStatus | null>(null);

  useEffect(() => {
    let live = true;
    void api.getHelperStatus().then((found) => {
      if (live) setStatus(found);
    });
    return () => {
      live = false;
    };
  }, [api]);

  const recheck = useCallback(() => {
    setStatus(null);
    void api.getHelperStatus().then(setStatus);
  }, [api]);

  const text = describeStatus(status);
  const tabs: TabDefinition<TabId>[] = [
    {
      id: 'crate',
      label: 'Crate',
      content: <p>Your crate is empty. Add songs from Spotify or import a Markdown list.</p>,
    },
    {
      id: 'settings',
      label: 'Settings',
      content: (
        <>
          <section aria-labelledby="helper-heading">
            <h2 id="helper-heading">Helper</h2>
            <HelperStatusCard
              status={status}
              extensionVersion={api.extensionVersion}
              onRecheck={recheck}
            />
          </section>
          <section aria-labelledby="downloads-heading">
            <h2 id="downloads-heading">Downloads</h2>
            <SettingsForm api={api} />
          </section>
        </>
      ),
    },
  ];

  return (
    <main className="app">
      <header className="app-header">
        <h1>CrateDigger</h1>
        <button
          type="button"
          className={`badge tone-${text.tone}`}
          title="Open Settings"
          onClick={() => {
            setTab('settings');
          }}
        >
          <span className="dot" aria-hidden="true" />
          {text.label}
        </button>
      </header>
      <Tabs label="Sections" tabs={tabs} selected={tab} onSelect={setTab} />
    </main>
  );
}
