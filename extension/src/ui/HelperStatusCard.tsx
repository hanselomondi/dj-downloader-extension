import { type HelperStatus } from '../lib/status';
import { describeStatus, INSTALL_GUIDE_URL } from './helperStatusText';

interface HelperStatusCardProps {
  status: HelperStatus | null;
  extensionVersion: string;
  onRecheck: () => void;
}

export function HelperStatusCard({ status, extensionVersion, onRecheck }: HelperStatusCardProps) {
  const text = describeStatus(status);
  const helperVersion =
    status?.state === 'connected' || status?.state === 'incompatible' ? status.helperVersion : null;
  return (
    <div className={`card tone-${text.tone}`}>
      <p className="card-title" role="status">
        <span className="dot" aria-hidden="true" />
        {text.label}
      </p>
      {text.detail && <p>{text.detail}</p>}
      {text.showGuide && (
        <p>
          <a href={INSTALL_GUIDE_URL} target="_blank" rel="noreferrer">
            Open the installation guide
          </a>
        </p>
      )}
      <dl className="versions">
        <dt>Extension</dt>
        <dd>v{extensionVersion}</dd>
        {helperVersion !== null && (
          <>
            <dt>Helper</dt>
            <dd>v{helperVersion}</dd>
          </>
        )}
        {status?.state === 'connected' && (
          <>
            <dt>yt-dlp</dt>
            <dd>{status.ytDlpVersion}</dd>
          </>
        )}
      </dl>
      <button type="button" onClick={onRecheck} disabled={status === null}>
        Check again
      </button>
    </div>
  );
}
