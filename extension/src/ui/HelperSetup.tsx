import { INSTALL_GUIDE_URL } from './helperStatusText';

interface HelperSetupProps {
  checking: boolean;
  onRecheck: () => void;
}

/** First-run guidance shown when the helper hasn't been installed yet. */
export function HelperSetup({ checking, onRecheck }: HelperSetupProps) {
  return (
    <section className="setup" aria-labelledby="helper-setup-heading">
      <h2 id="helper-setup-heading">Set up the CrateDigger helper</h2>
      <p>
        CrateDigger needs a small helper program on your computer to search YouTube Music, download
        songs and save them to your folder. You only need to install it once.
      </p>
      <ol className="setup-steps">
        <li>
          Install <strong>uv</strong> and <strong>ffmpeg</strong> by following the{' '}
          <a href={INSTALL_GUIDE_URL} target="_blank" rel="noreferrer">
            installation guide
          </a>{' '}
          for your system.
        </li>
        <li>
          Install the helper wheel, then run <code>cratedigger-helper install</code> in a terminal.
        </li>
        <li>Restart Chrome completely so it notices the helper, then check again.</li>
      </ol>
      <div className="actions">
        <button type="button" className="primary" onClick={onRecheck} disabled={checking}>
          {checking ? 'Checking…' : 'Check again'}
        </button>
      </div>
    </section>
  );
}
