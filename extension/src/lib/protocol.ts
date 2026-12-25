/**
 * Messages spoken between the extension and the local helper over Native Messaging.
 * This file mirrors docs/protocol.md; keep the two in step.
 */

/**
 * Version of the message protocol. Bump MAJOR for breaking changes; the helper reports
 * its own version in reply to `ping`.
 */
export const PROTOCOL_VERSION = '1.0';

/** Name the helper registers with Chrome (see `cratedigger-helper install`). */
export const HELPER_HOST_NAME = 'com.cratedigger.helper';

export type MediaFormat = 'mp3' | 'mp4';
export const BITRATES = [128, 192, 256, 320] as const;
export type Bitrate = (typeof BITRATES)[number];

// ---------------------------------------------------------------- requests (extension → helper)

export interface PingRequest {
  type: 'ping';
  requestId: string;
}

export interface SearchRequest {
  type: 'search';
  requestId: string;
  query: string;
  limit?: number;
}

export interface DownloadRequest {
  type: 'download';
  requestId: string;
  videoId: string;
  outputDir: string;
  title: string;
  artists: string[];
  featuring?: string[];
  album?: string;
  format?: MediaFormat;
  bitrateKbps?: Bitrate;
}

export interface CancelRequest {
  type: 'cancel';
  requestId: string;
  jobId: string;
}

export interface ScanRequest {
  type: 'scan';
  requestId: string;
  outputDir: string;
  readTags?: boolean;
}

export type HelperRequest =
  PingRequest | SearchRequest | DownloadRequest | CancelRequest | ScanRequest;

// ---------------------------------------------------------- replies and events (helper → extension)

export interface Pong {
  type: 'pong';
  requestId: string;
  helperVersion: string;
  protocolVersion: string;
  ytDlpVersion: string;
  ffmpegAvailable: boolean;
}

export interface SearchResult {
  videoId: string;
  title: string;
  artists: string[];
  durationSec: number | null;
  thumbnailUrl: string | null;
  album: string | null;
  kind: 'song' | 'video';
}

export interface SearchResults {
  type: 'searchResults';
  requestId: string;
  results: SearchResult[];
}

export type ProgressStage = 'downloading' | 'converting' | 'tagging';

export interface Progress {
  type: 'progress';
  jobId: string;
  stage: ProgressStage;
  percent: number;
}

export interface Done {
  type: 'done';
  requestId: string;
  jobId: string;
  path: string;
  skipped: boolean;
}

export interface CancelRequested {
  type: 'cancelRequested';
  requestId: string;
  jobId: string;
  found: boolean;
}

export interface ScannedFile {
  path: string;
  title: string;
  artists: string[];
  featuring: string[];
  source: 'tags' | 'filename';
}

export interface ScanResults {
  type: 'scanResults';
  requestId: string;
  files: ScannedFile[];
  done: boolean;
}

export type ErrorCode =
  | 'invalid_request'
  | 'not_found'
  | 'search_failed'
  | 'download_failed'
  | 'ffmpeg_missing'
  | 'path_outside_output_dir'
  | 'cancelled'
  | 'internal';

export interface HelperErrorMessage {
  type: 'error';
  requestId: string | null;
  jobId?: string;
  code: ErrorCode;
  message: string;
}

export type HelperMessage =
  Pong | SearchResults | Progress | Done | CancelRequested | ScanResults | HelperErrorMessage;

const MESSAGE_TYPES: ReadonlySet<string> = new Set<HelperMessage['type']>([
  'pong',
  'searchResults',
  'progress',
  'done',
  'cancelRequested',
  'scanResults',
  'error',
]);

/**
 * Check the fields used to route a message from the helper. The helper is local and
 * trusted, so payload fields are not validated one by one; anything that can't be routed
 * is dropped.
 */
export function parseHelperMessage(raw: unknown): HelperMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const message = raw as Record<string, unknown>;
  if (typeof message.type !== 'string' || !MESSAGE_TYPES.has(message.type)) return null;
  const routedBy = message.type === 'progress' ? message.jobId : message.requestId;
  const nullAllowed = message.type === 'error';
  if (typeof routedBy !== 'string' && !(nullAllowed && routedBy === null)) return null;
  return message as unknown as HelperMessage;
}

// ---------------------------------------------------------------------------------- versioning

export type Compatibility = 'compatible' | 'helper-outdated' | 'extension-outdated' | 'invalid';

/** Compare the helper's protocol version against ours. Only the MAJOR part must match. */
export function checkCompatibility(
  helperVersion: unknown,
  ours: string = PROTOCOL_VERSION,
): Compatibility {
  const helperMajor = parseMajor(helperVersion);
  const ourMajor = parseMajor(ours);
  if (helperMajor === null || ourMajor === null) return 'invalid';
  if (helperMajor === ourMajor) return 'compatible';
  return helperMajor < ourMajor ? 'helper-outdated' : 'extension-outdated';
}

function parseMajor(version: unknown): number | null {
  if (typeof version !== 'string') return null;
  const match = /^(\d+)\.\d+$/.exec(version.trim());
  return match ? Number(match[1]) : null;
}
