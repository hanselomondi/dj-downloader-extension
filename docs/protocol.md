# Extension ↔ helper protocol

**Protocol version: 1.0** (`PROTOCOL_VERSION` in `extension/src/lib/protocol.ts` and `helper/src/cratedigger_helper/__init__.py`. Keep them equal.)

> **Status:** draft. The messages below are implemented in v0.3.0. Only the version handshake exists today.

## Transport

Chrome [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging). The background service worker keeps one long-lived port open with `chrome.runtime.connectNative('com.cratedigger.helper')`. Each message is UTF-8 JSON preceded by its length as a 32-bit unsigned integer in native byte order. Helper-to-extension messages are capped by Chrome at 1 MB.

## Versioning

- `MAJOR.MINOR`. A new optional field or message bumps MINOR. Removing or renaming something, or changing its meaning, bumps MAJOR.
- The extension sends `ping` on connect. If the MAJOR versions differ, the side panel shows "helper outdated" or "extension outdated" and sends nothing else.

## Requests (extension → helper)

Every request has a `type` and a `requestId` (a UUID) that the replies echo back.

| type       | Fields                                                                                                                         | Reply                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `ping`     | —                                                                                                                              | `pong { helperVersion, protocolVersion, ytDlpVersion, ffmpegAvailable }`                                       |
| `search`   | `query`, `limit` (1–10)                                                                                                        | `searchResults { results: [{ videoId, title, artists, durationSec, thumbnailUrl, kind: "song" \| "video" }] }` |
| `download` | `videoId`, `format` (`mp3` \| `mp4`), `bitrateKbps`, `outputDir`, `filename` (no extension), `tags { title, artists, album? }` | `progress`… then `done` or `error`                                                                             |
| `cancel`   | `jobId`                                                                                                                        | `cancelled { jobId }`                                                                                          |
| `scan`     | `outputDir`                                                                                                                    | `scanResults { files: [{ path, title, artists }] }`                                                            |

## Events (helper → extension)

| type       | Fields                                                                           |
| ---------- | -------------------------------------------------------------------------------- |
| `progress` | `jobId`, `percent` (0–100), `stage` (`downloading` \| `converting` \| `tagging`) |
| `done`     | `jobId`, `path`                                                                  |
| `error`    | `requestId` or `jobId`, `code`, `message`                                        |

Error codes: `invalid_request`, `not_found`, `download_failed`, `ffmpeg_missing`, `path_outside_output_dir`, `internal`.
