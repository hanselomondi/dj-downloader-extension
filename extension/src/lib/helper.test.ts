import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CANCEL_TIMEOUT_MS,
  DEFAULT_IDLE_MS,
  HelperConnection,
  type HelperConnectionOptions,
  HelperError,
  type NativePort,
  PING_TIMEOUT_MS,
} from './helper';

class FakePort implements NativePort {
  sent: Record<string, unknown>[] = [];
  disconnected = false;
  failPost = false;
  private readonly messageListeners: ((message: unknown) => void)[] = [];
  private readonly disconnectListeners: (() => void)[] = [];

  onMessage = {
    addListener: (callback: (message: unknown) => void) => {
      this.messageListeners.push(callback);
    },
  };
  onDisconnect = {
    addListener: (callback: () => void) => {
      this.disconnectListeners.push(callback);
    },
  };

  postMessage(message: unknown): void {
    if (this.failPost) throw new Error('Attempting to use a disconnected port object');
    this.sent.push(message as Record<string, unknown>);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  /** Deliver a message from the helper. */
  emit(message: unknown): void {
    for (const listener of this.messageListeners) listener(message);
  }

  /** Simulate the helper going away. */
  drop(): void {
    for (const listener of this.disconnectListeners) listener();
  }
}

const PONG = {
  type: 'pong',
  requestId: 'id-1',
  helperVersion: '0.1.0',
  protocolVersion: '1.0',
  ytDlpVersion: '2026.12.12',
  ffmpegAvailable: true,
};

function setup(overrides: Partial<HelperConnectionOptions> = {}) {
  const ports: FakePort[] = [];
  let lastError: string | undefined;
  let next = 0;
  const connection = new HelperConnection({
    connect: () => {
      const port = new FakePort();
      ports.push(port);
      return port;
    },
    lastError: () => lastError,
    newId: () => `id-${String(++next)}`,
    ...overrides,
  });
  const port = (index = ports.length - 1): FakePort => {
    const found = ports[index];
    if (!found) throw new Error(`no port ${String(index)}`);
    return found;
  };
  return {
    connection,
    ports,
    port,
    setLastError: (message: string | undefined) => {
      lastError = message;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('HelperConnection requests', () => {
  it('connects on first use and answers ping', async () => {
    const { connection, ports, port } = setup();
    expect(connection.connected).toBe(false);
    const reply = connection.ping();
    expect(connection.connected).toBe(true);
    expect(port().sent).toEqual([{ type: 'ping', requestId: 'id-1' }]);
    port().emit(PONG);
    await expect(reply).resolves.toEqual(PONG);
    expect(ports).toHaveLength(1);
  });

  it('reuses the open port', async () => {
    const { connection, ports, port } = setup();
    const first = connection.ping();
    const second = connection.ping();
    port().emit(PONG);
    port().emit({ ...PONG, requestId: 'id-2' });
    await Promise.all([first, second]);
    expect(ports).toHaveLength(1);
  });

  it('matches replies that arrive out of order', async () => {
    const { connection, port } = setup();
    const first = connection.ping();
    const second = connection.ping();
    port().emit({ ...PONG, requestId: 'id-2', helperVersion: 'second' });
    port().emit({ ...PONG, requestId: 'id-1', helperVersion: 'first' });
    await expect(first).resolves.toMatchObject({ helperVersion: 'first' });
    await expect(second).resolves.toMatchObject({ helperVersion: 'second' });
  });

  it('searches, sending a limit only when given', async () => {
    const { connection, port } = setup();
    const results = [{ videoId: 'TG5nGZOmE-w', title: 'Calm Down' }];
    const plain = connection.search('Rema Calm Down');
    const limited = connection.search('Rema Calm Down', 3);
    expect(port().sent).toEqual([
      { type: 'search', requestId: 'id-1', query: 'Rema Calm Down' },
      { type: 'search', requestId: 'id-2', query: 'Rema Calm Down', limit: 3 },
    ]);
    port().emit({ type: 'searchResults', requestId: 'id-1', results });
    port().emit({ type: 'searchResults', requestId: 'id-2', results: [] });
    await expect(plain).resolves.toEqual(results);
    await expect(limited).resolves.toEqual([]);
  });

  it('cancels a job', async () => {
    const { connection, port } = setup();
    const reply = connection.cancel('job-9');
    expect(port().sent).toEqual([{ type: 'cancel', requestId: 'id-1', jobId: 'job-9' }]);
    const answer = { type: 'cancelRequested', requestId: 'id-1', jobId: 'job-9', found: true };
    port().emit(answer);
    await expect(reply).resolves.toEqual(answer);
  });

  it('rejects with the helper error code', async () => {
    const { connection, port } = setup();
    const reply = connection.search('x');
    port().emit({ type: 'error', requestId: 'id-1', code: 'search_failed', message: 'offline' });
    await expect(reply).rejects.toEqual(new HelperError('search_failed', 'offline'));
  });

  it('rejects an unexpected reply type as internal', async () => {
    const { connection, port } = setup();
    const reply = connection.ping();
    port().emit({ type: 'searchResults', requestId: 'id-1', results: [] });
    await expect(reply).rejects.toMatchObject({
      code: 'internal',
      message: 'Expected pong but the helper sent searchResults.',
    });
  });

  it('ignores messages it cannot route', async () => {
    const { connection, port } = setup();
    const reply = connection.ping();
    port().emit('garbage');
    port().emit({ ...PONG, requestId: 'someone-else' });
    port().emit({ type: 'error', requestId: null, code: 'invalid_request', message: 'bad frame' });
    port().emit({ type: 'progress', jobId: 'unknown', stage: 'downloading', percent: 1 });
    port().emit(PONG);
    await expect(reply).resolves.toEqual(PONG);
  });

  it('makes request ids with crypto.randomUUID by default', () => {
    const port = new FakePort();
    const connection = new HelperConnection({ connect: () => port, lastError: () => undefined });
    void connection.ping();
    expect(port.sent[0]?.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('HelperConnection downloads', () => {
  const params = {
    videoId: 'TG5nGZOmE-w',
    outputDir: '/music',
    title: 'Calm Down',
    artists: ['Rema'],
  };

  it('reports progress and resolves when done', async () => {
    const { connection, port } = setup();
    const onProgress = vi.fn();
    const job = connection.download(params, onProgress);
    expect(job.jobId).toBe('id-1');
    expect(port().sent).toEqual([{ ...params, type: 'download', requestId: 'id-1' }]);
    const progress = { type: 'progress', jobId: 'id-1', stage: 'downloading', percent: 40 };
    port().emit(progress);
    const done = {
      type: 'done',
      requestId: 'id-1',
      jobId: 'id-1',
      path: '/music/a.mp3',
      skipped: false,
    };
    port().emit(done);
    await expect(job.done).resolves.toEqual(done);
    expect(onProgress).toHaveBeenCalledWith(progress);
  });

  it('works without a progress callback and is not timed out', async () => {
    const { connection, port } = setup();
    const job = connection.download(params);
    port().emit({ type: 'progress', jobId: 'id-1', stage: 'converting', percent: 0 });
    vi.advanceTimersByTime(10 * 60_000);
    port().emit({ type: 'done', requestId: 'id-1', jobId: 'id-1', path: '/x', skipped: true });
    await expect(job.done).resolves.toMatchObject({ skipped: true });
  });

  it('rejects when the download fails', async () => {
    const { connection, port } = setup();
    const job = connection.download(params);
    port().emit({
      type: 'error',
      requestId: 'id-1',
      jobId: 'id-1',
      code: 'cancelled',
      message: 'Cancelled',
    });
    await expect(job.done).rejects.toMatchObject({ code: 'cancelled' });
  });
});

describe('HelperConnection scans', () => {
  it('gathers every page', async () => {
    const { connection, port } = setup();
    const files = connection.scan('/music');
    expect(port().sent).toEqual([
      { type: 'scan', requestId: 'id-1', outputDir: '/music', readTags: true },
    ]);
    port().emit({
      type: 'scanResults',
      requestId: 'id-1',
      files: [{ path: '/music/a.mp3' }],
      done: false,
    });
    port().emit({
      type: 'scanResults',
      requestId: 'id-1',
      files: [{ path: '/music/b.mp3' }],
      done: true,
    });
    await expect(files).resolves.toEqual([{ path: '/music/a.mp3' }, { path: '/music/b.mp3' }]);
  });

  it('can skip reading tags', () => {
    const { connection, port } = setup();
    void connection.scan('/music', false);
    expect(port().sent[0]).toMatchObject({ readTags: false });
  });

  it('rejects on an error', async () => {
    const { connection, port } = setup();
    const files = connection.scan('/missing');
    port().emit({ type: 'error', requestId: 'id-1', code: 'not_found', message: 'No such folder' });
    await expect(files).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('HelperConnection failures', () => {
  it("fails everything in flight with Chrome's reason when the port drops", async () => {
    const { connection, port, setLastError, ports } = setup();
    const ping = connection.ping();
    const job = connection.download({ videoId: 'v', outputDir: '/m', title: 't', artists: ['a'] });
    setLastError('Specified native messaging host not found.');
    port().drop();
    const expected = new HelperError('disconnected', 'Specified native messaging host not found.');
    await expect(ping).rejects.toEqual(expected);
    await expect(job.done).rejects.toEqual(expected);
    expect(connection.connected).toBe(false);

    // The next request opens a fresh port.
    void connection.ping();
    expect(ports).toHaveLength(2);
  });

  it('uses a generic reason when Chrome gives none', async () => {
    const { connection, port } = setup();
    const ping = connection.ping();
    port().drop();
    await expect(ping).rejects.toEqual(
      new HelperError('disconnected', 'The helper closed the connection.'),
    );
  });

  it('rejects when connecting throws', async () => {
    const { connection } = setup({
      connect: () => {
        throw new Error('Invalid native messaging host name specified.');
      },
    });
    await expect(connection.ping()).rejects.toEqual(
      new HelperError('disconnected', 'Invalid native messaging host name specified.'),
    );
    expect(connection.connected).toBe(false);
  });

  it('rejects when posting to a dead port, and fails what else was waiting', async () => {
    const { connection, port } = setup();
    const waiting = connection.ping();
    port().failPost = true;
    const failed = connection.ping();
    await expect(failed).rejects.toMatchObject({ code: 'disconnected' });
    await expect(waiting).rejects.toMatchObject({ code: 'disconnected' });
  });

  it('stringifies non-Error throws', async () => {
    const { connection } = setup({
      connect: () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- exercising odd throws
        throw 'boom';
      },
    });
    await expect(connection.ping()).rejects.toMatchObject({ message: 'boom' });
  });

  it('times out a request the helper never answers, and ignores a late reply', async () => {
    const { connection, port } = setup();
    const ping = connection.ping();
    vi.advanceTimersByTime(PING_TIMEOUT_MS);
    await expect(ping).rejects.toEqual(
      new HelperError('timeout', "The helper didn't answer in time."),
    );
    port().emit(PONG);
  });

  it('clears the timeout once answered', async () => {
    const { connection, port } = setup();
    const cancel = connection.cancel('j');
    port().emit({ type: 'cancelRequested', requestId: 'id-1', jobId: 'j', found: false });
    await cancel;
    vi.advanceTimersByTime(CANCEL_TIMEOUT_MS);
    expect(vi.getTimerCount()).toBe(1); // only the idle timer
  });

  it('ignores events from a port it already replaced', async () => {
    const { connection, port, setLastError } = setup();
    void connection.ping().catch(() => undefined);
    const old = port(0);
    connection.close();
    const ping = connection.ping();
    setLastError('stale');
    old.drop();
    old.emit(PONG);
    port(1).emit({ ...PONG, requestId: 'id-2' });
    await expect(ping).resolves.toMatchObject({ requestId: 'id-2' });
  });
});

describe('HelperConnection lifetime', () => {
  it('closes the port after being idle, then reconnects on demand', async () => {
    const { connection, port, ports } = setup();
    const ping = connection.ping();
    port().emit(PONG);
    await ping;
    vi.advanceTimersByTime(DEFAULT_IDLE_MS - 1);
    expect(port().disconnected).toBe(false);
    vi.advanceTimersByTime(1);
    expect(port().disconnected).toBe(true);
    expect(connection.connected).toBe(false);
    void connection.ping();
    expect(ports).toHaveLength(2);
  });

  it('stays open while anything is in flight', async () => {
    const { connection, port } = setup({ idleMs: 1000 });
    const first = connection.ping();
    const job = connection.download({ videoId: 'v', outputDir: '/m', title: 't', artists: ['a'] });
    port().emit(PONG);
    await first;
    vi.advanceTimersByTime(5000);
    expect(port().disconnected).toBe(false);
    port().emit({
      type: 'done',
      requestId: 'id-2',
      jobId: 'id-2',
      path: '/m/t.mp3',
      skipped: false,
    });
    await job.done;
    vi.advanceTimersByTime(1000);
    expect(port().disconnected).toBe(true);
  });

  it('restarts the idle clock when a new request arrives', async () => {
    const { connection, port } = setup({ idleMs: 1000 });
    const first = connection.ping();
    port().emit(PONG);
    await first;
    vi.advanceTimersByTime(900);
    const second = connection.ping();
    port().emit({ ...PONG, requestId: 'id-2' });
    await second;
    vi.advanceTimersByTime(900);
    expect(port().disconnected).toBe(false);
  });

  it('close fails what is in flight and is safe to repeat', async () => {
    const { connection, port } = setup();
    const ping = connection.ping();
    connection.close();
    await expect(ping).rejects.toEqual(
      new HelperError('disconnected', 'The connection was closed.'),
    );
    expect(port().disconnected).toBe(true);
    connection.close();
  });
});
