# Extension ↔ helper protocol

**Protocol version: 1.0.** It's `PROTOCOL_VERSION` in `extension/src/lib/protocol.ts` and in `helper/src/cratedigger_helper/__init__.py`; keep the two equal.

## Transport

Chrome [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging). The background service worker keeps one port open with `chrome.runtime.connectNative('com.cratedigger.helper')`. Chrome starts the helper with the extension's origin as its first argument (`chrome-extension://aoebllkjmoebbillpmigofagijhhcjph/`), which is how `cratedigger-helper` knows to run as a host rather than as a CLI.

The extension opens the port on first use and closes it after 30 seconds with nothing in flight, which ends the helper process; the next request starts it again.

Each message is UTF-8 JSON preceded by its length as a 32-bit unsigned integer in native byte order. Chrome caps helper → extension messages at 1 MiB, and extension → helper messages at 64 MiB. A malformed frame makes the helper send one `error` with `requestId: null` and exit; the extension should reconnect.

The helper handles requests concurrently. `ping` and `cancel` are answered at once, even while downloads run. Replies to different requests can arrive in any order, so match them on `requestId` (and `jobId` for downloads).

## Versioning

- Versions are `MAJOR.MINOR`. Adding an optional field or a new message bumps MINOR. Removing or renaming something, or changing what it means, bumps MAJOR.
- The extension sends `ping` first. If the MAJOR versions differ, the side panel shows "helper outdated" or "extension outdated" and sends nothing else.

## Requests (extension → helper)

Every request has a `type` and a `requestId`: a non-empty string of up to 100 characters, typically a UUID. Paths must be absolute; a leading `~` is expanded.

| type       | Fields                                                                                                                                                                            | Replies                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `ping`     | none                                                                                                                                                                              | `pong`                                                                            |
| `search`   | `query`, `limit?` (1–10, default 5)                                                                                                                                               | `searchResults`                                                                   |
| `download` | `videoId`, `outputDir`, `title`, `artists` (non-empty list), `featuring?` (list), `album?`, `format?` (`mp3` default, or `mp4`), `bitrateKbps?` (128, 192, 256, 320; default 320) | `progress`, then `done` or `error`. The download's `jobId` equals its `requestId` |
| `cancel`   | `jobId`                                                                                                                                                                           | `cancelRequested`; the download then ends with `error` code `cancelled`           |
| `scan`     | `outputDir`, `readTags?` (default `true`)                                                                                                                                         | one or more `scanResults` pages; the last has `done: true`                        |

## Replies and events (helper → extension)

| type              | Fields                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| `pong`            | `requestId`, `helperVersion`, `protocolVersion`, `ytDlpVersion`, `ffmpegAvailable`                                  |
| `searchResults`   | `requestId`, `results: [{ videoId, title, artists, durationSec, thumbnailUrl, album, kind: "song" \| "video" }]`    |
| `progress`        | `jobId`, `stage` (`downloading` \| `converting` \| `tagging`), `percent` (whole number 0–100, sent when it changes) |
| `done`            | `requestId`, `jobId`, `path`, `skipped` (`true` if the file already existed and nothing was downloaded)             |
| `cancelRequested` | `requestId`, `jobId`, `found` (`false` if no such job was running)                                                  |
| `scanResults`     | `requestId`, `files: [{ path, title, artists, featuring, source: "tags" \| "filename" }]`, `done`                   |
| `error`           | `requestId` (`null` if the request had none), `jobId` (for downloads), `code`, `message`                            |

Results are paged at up to 500 files per `scanResults` message, which keeps each message well under the 1 MiB limit.

### Error codes

| code                      | Meaning                                                                  |
| ------------------------- | ------------------------------------------------------------------------ |
| `invalid_request`         | Missing or malformed field, unknown `type`, duplicate `jobId`, bad frame |
| `not_found`               | The folder doesn't exist                                                 |
| `search_failed`           | YouTube Music couldn't be reached or answered unexpectedly               |
| `download_failed`         | yt-dlp couldn't download or convert the song (message says why)          |
| `ffmpeg_missing`          | ffmpeg isn't installed or isn't on the helper's `PATH`                   |
| `path_outside_output_dir` | The song's name would place the file outside `outputDir`                 |
| `cancelled`               | The download was cancelled; its partial files were removed               |
| `internal`                | A bug in the helper; details are in the helper's log file                |

## Example

```jsonc
→ {"type":"download","requestId":"d1","videoId":"TG5nGZOmE-w","outputDir":"/home/dj/Music/Crate",
   "title":"Calm Down","artists":["Rema","Selena Gomez"],"featuring":["Selena Gomez"]}
← {"type":"progress","jobId":"d1","stage":"downloading","percent":0}
← …
← {"type":"progress","jobId":"d1","stage":"tagging","percent":100}
← {"type":"done","requestId":"d1","jobId":"d1",
   "path":"/home/dj/Music/Crate/Calm Down (feat. Selena Gomez) - Rema, Selena Gomez.mp3","skipped":false}
```

## Logs

The helper logs to stderr and to a rotating log file:

- Linux: `~/.local/state/cratedigger/helper.log`
- macOS: `~/Library/Logs/CrateDigger/helper.log`
- Windows: `%LOCALAPPDATA%\CrateDigger\helper.log`
