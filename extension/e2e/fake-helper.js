// A stand-in for cratedigger-helper in E2E tests: speaks the Native Messaging framing and
// answers with canned data, never touching the network or the disk.
//
// FAKE_HELPER_SCENARIO picks how it behaves:
//   ok         a current helper with ffmpeg
//   no-ffmpeg  a current helper that can't find ffmpeg
//   outdated   a helper speaking an older protocol
//   crash      exits before answering
//
// Search knows a few songs (see SONGS); anything else finds nothing. Scanning any
// folder finds the songs in FOLDER. Downloads report
// progress and finish after about a second, except the video "slow", which runs until
// it is cancelled.
import os from 'node:os';
import process from 'node:process';

const scenario = process.env.FAKE_HELPER_SCENARIO ?? 'ok';
const littleEndian = os.endianness() === 'LE';

if (scenario === 'crash') process.exit(1);

const result = (videoId, title, artists, kind = 'song') => ({
  videoId,
  title,
  artists,
  durationSec: 200,
  thumbnailUrl: null,
  album: null,
  kind,
});

/** Canned search results, by the artist-first query the extension sends. */
const SONGS = {
  'Tyla Water': [
    result('water-cover', 'Water (Cover)', ['Someone Else']),
    result('water', 'Water', ['Tyla']),
  ],
  'Rema Selena Gomez Calm Down': [result('calm-down', 'Calm Down', ['Rema', 'Selena Gomez'])],
  'Snail Slow Song': [result('slow', 'Slow Song', ['Snail'])],
  // Only a lookalike by someone else: an uncertain match.
  'Mystery Unknown Track': [result('unsure', 'Unknown Track', ['Someone Else'])],
};

/** What a folder scan finds, whatever the folder. */
const FOLDER = [
  {
    file: 'Peru - Fireboy DML, Ed Sheeran.mp3',
    title: 'Peru',
    artists: ['Fireboy DML', 'Ed Sheeran'],
  },
  { file: 'Rush - Ayra Starr.mp3', title: 'Rush', artists: ['Ayra Starr'] },
];

/** Running downloads: jobId → timer. */
const jobs = new Map();

function send(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(4);
  if (littleEndian) header.writeUInt32LE(body.length);
  else header.writeUInt32BE(body.length);
  process.stdout.write(Buffer.concat([header, body]));
}

function fileName({ title, artists, featuring = [], format = 'mp3' }) {
  const guests = featuring.length ? ` (feat. ${featuring.join(', ')})` : '';
  return `${title}${guests} - ${artists.join(', ')}.${format}`;
}

function download(request) {
  const jobId = request.requestId;
  const steps = [
    ['downloading', 0],
    ['downloading', 50],
    ['downloading', 100],
    ['converting', 100],
    ['tagging', 100],
  ];
  let step = 0;
  const tick = () => {
    if (request.videoId === 'slow' && step === 2) return; // stall until cancelled
    const next = steps[step++];
    if (next) {
      send({ type: 'progress', jobId, stage: next[0], percent: next[1] });
      jobs.set(jobId, setTimeout(tick, 200));
      return;
    }
    jobs.delete(jobId);
    send({
      type: 'done',
      requestId: jobId,
      jobId,
      path: `${request.outputDir}/${fileName(request)}`,
      skipped: false,
    });
  };
  tick();
}

function cancel(request) {
  const timer = jobs.get(request.jobId);
  send({
    type: 'cancelRequested',
    requestId: request.requestId,
    jobId: request.jobId,
    found: !!timer,
  });
  if (!timer) return;
  clearTimeout(timer);
  jobs.delete(request.jobId);
  send({
    type: 'error',
    requestId: request.jobId,
    jobId: request.jobId,
    code: 'cancelled',
    message: 'Download cancelled',
  });
}

function handle(request) {
  switch (request.type) {
    case 'ping':
      send({
        type: 'pong',
        requestId: request.requestId,
        helperVersion: '0.0.0-fake',
        protocolVersion: scenario === 'outdated' ? '0.9' : '1.0',
        ytDlpVersion: '2026.12.12',
        ffmpegAvailable: scenario !== 'no-ffmpeg',
      });
      return;
    case 'search':
      send({
        type: 'searchResults',
        requestId: request.requestId,
        results: SONGS[request.query] ?? [],
      });
      return;
    case 'download':
      download(request);
      return;
    case 'cancel':
      cancel(request);
      return;
    case 'scan':
      send({
        type: 'scanResults',
        requestId: request.requestId,
        files: FOLDER.map(({ file, title, artists }) => ({
          path: `${request.outputDir}/${file}`,
          title,
          artists,
          featuring: [],
          source: 'tags',
        })),
        done: true,
      });
      return;
    default:
      send({
        type: 'error',
        requestId: request.requestId,
        code: 'invalid_request',
        message: `The fake helper doesn't answer ${String(request.type)}.`,
      });
  }
}

let buffer = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const length = littleEndian ? buffer.readUInt32LE(0) : buffer.readUInt32BE(0);
    if (buffer.length < 4 + length) return;
    const request = JSON.parse(buffer.subarray(4, 4 + length).toString('utf8'));
    buffer = buffer.subarray(4 + length);
    handle(request);
  }
});
process.stdin.on('end', () => process.exit(0));
