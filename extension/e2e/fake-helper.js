// A stand-in for cratedigger-helper in E2E tests: speaks the Native Messaging framing and
// answers `ping`. FAKE_HELPER_SCENARIO picks how it behaves:
//   ok         a current helper with ffmpeg
//   no-ffmpeg  a current helper that can't find ffmpeg
//   outdated   a helper speaking an older protocol
//   crash      exits before answering
import os from 'node:os';
import process from 'node:process';

const scenario = process.env.FAKE_HELPER_SCENARIO ?? 'ok';
const littleEndian = os.endianness() === 'LE';

if (scenario === 'crash') process.exit(1);

function send(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(4);
  if (littleEndian) header.writeUInt32LE(body.length);
  else header.writeUInt32BE(body.length);
  process.stdout.write(Buffer.concat([header, body]));
}

function reply(request) {
  if (request.type !== 'ping') {
    return {
      type: 'error',
      requestId: request.requestId,
      code: 'invalid_request',
      message: 'The fake helper only answers ping.',
    };
  }
  return {
    type: 'pong',
    requestId: request.requestId,
    helperVersion: '0.0.0-fake',
    protocolVersion: scenario === 'outdated' ? '0.9' : '1.0',
    ytDlpVersion: '2026.12.12',
    ffmpegAvailable: scenario !== 'no-ffmpeg',
  };
}

let buffer = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const length = littleEndian ? buffer.readUInt32LE(0) : buffer.readUInt32BE(0);
    if (buffer.length < 4 + length) return;
    const request = JSON.parse(buffer.subarray(4, 4 + length).toString('utf8'));
    buffer = buffer.subarray(4 + length);
    send(reply(request));
  }
});
process.stdin.on('end', () => process.exit(0));
