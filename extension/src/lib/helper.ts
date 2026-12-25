import {
  type CancelRequested,
  type Done,
  type DownloadRequest,
  type ErrorCode,
  type HelperMessage,
  type HelperRequest,
  parseHelperMessage,
  type Pong,
  type Progress,
  type ScannedFile,
  type SearchResult,
} from './protocol';

/** The part of `chrome.runtime.Port` the connection uses. */
export interface NativePort {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(callback: (message: unknown) => void): void };
  onDisconnect: { addListener(callback: () => void): void };
}

export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface HelperConnectionOptions {
  /** Opens the native port (`chrome.runtime.connectNative`). */
  connect: () => NativePort;
  /** Reads `chrome.runtime.lastError?.message`; Chrome only sets it inside `onDisconnect`. */
  lastError: () => string | undefined;
  newId?: () => string;
  timers?: Timers;
  /** Close the port after this long with nothing in flight, so the helper and worker can sleep. */
  idleMs?: number;
}

/** Codes from the helper, plus the two the connection itself raises. */
export type HelperErrorCode = ErrorCode | 'disconnected' | 'timeout';

export class HelperError extends Error {
  override readonly name = 'HelperError';

  constructor(
    readonly code: HelperErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface DownloadJob {
  jobId: string;
  done: Promise<Done>;
}

export type DownloadParams = Omit<DownloadRequest, 'type' | 'requestId'>;

export const DEFAULT_IDLE_MS = 30_000;
export const PING_TIMEOUT_MS = 15_000;
export const SEARCH_TIMEOUT_MS = 30_000;
export const CANCEL_TIMEOUT_MS = 10_000;

const CLOSED_MESSAGE = 'The helper closed the connection.';

interface Pending {
  /** Handle one message for this request; return true once the request is finished. */
  receive(message: HelperMessage): boolean;
  fail(error: HelperError): void;
  timeout?: unknown;
}

/**
 * One Native Messaging connection to the helper, opened on first use and closed when idle.
 * Replies are matched to requests by `requestId` (`jobId` for download progress).
 */
export class HelperConnection {
  private port: NativePort | null = null;
  private readonly pending = new Map<string, Pending>();
  private idleTimer: unknown = null;
  private readonly newId: () => string;
  private readonly timers: Timers;
  private readonly idleMs: number;

  constructor(private readonly options: HelperConnectionOptions) {
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.timers = options.timers ?? {
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
    };
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
  }

  /** Whether a port is currently open. */
  get connected(): boolean {
    return this.port !== null;
  }

  ping(): Promise<Pong> {
    return this.single({ type: 'ping', requestId: this.newId() }, 'pong', PING_TIMEOUT_MS);
  }

  async search(query: string, limit?: number): Promise<SearchResult[]> {
    const request = { type: 'search' as const, requestId: this.newId(), query };
    const reply = await this.single(
      limit === undefined ? request : { ...request, limit },
      'searchResults',
      SEARCH_TIMEOUT_MS,
    );
    return reply.results;
  }

  cancel(jobId: string): Promise<CancelRequested> {
    return this.single(
      { type: 'cancel', requestId: this.newId(), jobId },
      'cancelRequested',
      CANCEL_TIMEOUT_MS,
    );
  }

  /** Start a download. Its `jobId` is what `cancel` takes. */
  download(params: DownloadParams, onProgress?: (progress: Progress) => void): DownloadJob {
    const jobId = this.newId();
    const done = new Promise<Done>((resolve, reject) => {
      this.send(
        { ...params, type: 'download', requestId: jobId },
        {
          receive: (message) => {
            if (message.type === 'progress') {
              onProgress?.(message);
              return false;
            }
            return settle(message, 'done', resolve, reject);
          },
          fail: reject,
        },
      );
    });
    return { jobId, done };
  }

  /** List the songs in a folder, gathering every page of results. */
  scan(outputDir: string, readTags = true): Promise<ScannedFile[]> {
    const files: ScannedFile[] = [];
    return new Promise((resolve, reject) => {
      this.send(
        { type: 'scan', requestId: this.newId(), outputDir, readTags },
        {
          receive: (message) => {
            if (message.type !== 'scanResults') {
              reject(unexpected(message, 'scanResults'));
              return true;
            }
            files.push(...message.files);
            if (message.done) resolve(files);
            return message.done;
          },
          fail: reject,
        },
      );
    });
  }

  /** Close the port now. Anything still in flight fails with `disconnected`. */
  close(): void {
    const port = this.port;
    if (port === null) return;
    this.dropPort(new HelperError('disconnected', 'The connection was closed.'));
    port.disconnect();
  }

  private single<K extends HelperMessage['type']>(
    request: HelperRequest,
    expected: K,
    timeoutMs: number,
  ): Promise<MessageOf<K>> {
    return new Promise((resolve, reject) => {
      const pending = {
        receive: (message: HelperMessage) => settle(message, expected, resolve, reject),
        fail: reject,
      };
      this.send(request, pending, timeoutMs);
    });
  }

  private send(request: HelperRequest, pending: Pending, timeoutMs?: number): void {
    this.cancelIdle();
    let port: NativePort;
    try {
      port = this.open();
      port.postMessage(request);
    } catch (error) {
      // connectNative can throw synchronously, and postMessage throws on a port that
      // died before its onDisconnect ran.
      const failure = new HelperError('disconnected', errorMessage(error));
      this.dropPort(failure);
      pending.fail(failure);
      return;
    }
    if (timeoutMs !== undefined) {
      pending.timeout = this.timers.setTimeout(() => {
        this.finish(request.requestId, pending);
        pending.fail(new HelperError('timeout', "The helper didn't answer in time."));
      }, timeoutMs);
    }
    this.pending.set(request.requestId, pending);
  }

  private open(): NativePort {
    if (this.port) return this.port;
    const port = this.options.connect();
    port.onMessage.addListener((raw) => {
      if (this.port === port) this.receive(raw);
    });
    port.onDisconnect.addListener(() => {
      if (this.port !== port) return;
      this.dropPort(new HelperError('disconnected', this.options.lastError() ?? CLOSED_MESSAGE));
    });
    this.port = port;
    return port;
  }

  private receive(raw: unknown): void {
    const message = parseHelperMessage(raw);
    if (message === null) return;
    const key = message.type === 'progress' ? message.jobId : message.requestId;
    // An error with requestId null means the helper rejected a frame and is exiting;
    // onDisconnect fails everything in flight.
    if (key === null) return;
    const pending = this.pending.get(key);
    if (pending?.receive(message)) this.finish(key, pending);
  }

  private finish(requestId: string, pending: Pending): void {
    if (pending.timeout !== undefined) this.timers.clearTimeout(pending.timeout);
    this.pending.delete(requestId);
    this.scheduleIdle();
  }

  private dropPort(error: HelperError): void {
    this.port = null;
    this.cancelIdle();
    const failed = [...this.pending.values()];
    this.pending.clear();
    for (const pending of failed) {
      if (pending.timeout !== undefined) this.timers.clearTimeout(pending.timeout);
      pending.fail(error);
    }
  }

  private scheduleIdle(): void {
    if (this.pending.size > 0 || this.port === null) return;
    this.cancelIdle();
    this.idleTimer = this.timers.setTimeout(() => {
      this.idleTimer = null;
      this.close();
    }, this.idleMs);
  }

  private cancelIdle(): void {
    if (this.idleTimer === null) return;
    this.timers.clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}

type MessageOf<K extends HelperMessage['type']> = Extract<HelperMessage, { type: K }>;

/** Resolve on the expected reply and reject on anything else. Always finishes the request. */
function settle<K extends HelperMessage['type']>(
  message: HelperMessage,
  expected: K,
  resolve: (value: MessageOf<K>) => void,
  reject: (error: HelperError) => void,
): true {
  if (message.type === expected) {
    resolve(message as MessageOf<K>);
  } else {
    reject(unexpected(message, expected));
  }
  return true;
}

function unexpected(message: HelperMessage, expected: string): HelperError {
  return message.type === 'error'
    ? new HelperError(message.code, message.message)
    : new HelperError('internal', `Expected ${expected} but the helper sent ${message.type}.`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
