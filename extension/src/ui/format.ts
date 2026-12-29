import { type ProgressStage } from '../lib/protocol';

/** `3:05`, or an empty string when unknown. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '';
  const whole = Math.round(seconds);
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, '0')}`;
}

/** A human-readable message from anything thrown. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `1 song`, `3 songs`. */
export function plural(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

export function previewUrl(videoId: string): string {
  return `https://music.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

const STAGE_LABELS: Record<ProgressStage, string> = {
  downloading: 'Downloading',
  converting: 'Converting',
  tagging: 'Tagging',
};

export function stageLabel(stage: ProgressStage, percent: number): string {
  return `${STAGE_LABELS[stage]} ${String(percent)}%`;
}

/** The file name from a full path on any OS. */
export function fileName(path: string): string {
  return path.replace(/^.*[\\/]/, '');
}

/** A date in the user's locale, such as `26 Dec 2026`. */
export function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(timestamp);
}
