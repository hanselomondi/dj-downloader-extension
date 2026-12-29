# Architecture

This is the technical overview for contributors. For what CrateDigger does from a user's point of view, see the [README](../README.md).

## Components

```text
open.spotify.com ─ content script "+ Crate" ─┐
Markdown import ─ parser ────────────────────┤
                                             ▼
   Side panel (React) ⇄ background service worker ⇄ chrome.storage / IndexedDB (crate + history)
                                             │ chrome.runtime.connectNative (JSON messages)
                                             ▼
   helper (Python): search (ytmusicapi) · download (yt-dlp) · convert + tag + cover art (ffmpeg) · scan folder
                                             ▼
                        <output folder>/<Song> (feat. X) - <Artists>.mp3
```

| Component                 | Location                                                                      | Responsibility                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Side panel                | `extension/entrypoints/sidepanel/`, UI in `extension/src/ui/`                 | Crate, import, history and settings screens                                                      |
| Background service worker | `extension/entrypoints/background.ts`, logic in `extension/src/background/`   | Owns the connection to the helper and passes messages between it and the UI                      |
| Spotify content script    | `extension/entrypoints/spotify.content.ts`, logic in `extension/src/spotify/` | Adds **+ Crate** buttons to open.spotify.com and reads title, artists and duration from the page |
| Shared logic              | `extension/src/lib/`                                                          | Parsing, filenames, duplicate detection, match scoring, protocol types. Pure and unit-tested     |
| Helper                    | `helper/src/cratedigger_helper/`                                              | Search, download, conversion, tagging, folder scan, and registering itself with Chrome           |

## Why a local helper?

A Manifest V3 extension can't run programs, transcode audio or write to arbitrary folders. [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) is Chrome's supported way for an extension to talk to a program installed on the user's machine. Chrome starts the helper on demand and talks to it over stdin/stdout.

The alternatives considered were automating third-party downloader websites (fragile and full of ads) and a hosted backend (YouTube often blocks server IPs, and it costs money to run). Both were rejected.

## Key decisions

- **Stable extension ID.** `manifest.key` in `extension/wxt.config.ts` pins the ID to `aoebllkjmoebbillpmigofagijhhcjph` even when the extension is loaded unpacked. The helper's Native Messaging manifest only accepts that ID (`allowed_origins`), so no other extension can drive it.
- **No Spotify login.** The content script reads the DOM of a page the user already has open, so there's no OAuth and no Spotify developer app. All Spotify selectors live in one file (`extension/src/spotify/selectors.ts`), so it's quick to fix when Spotify changes its markup.
- **Tagging through ffmpeg.** Metadata and cover art are written by yt-dlp's ffmpeg postprocessors rather than `mutagen` (GPL), which keeps the dependency tree compatible with the MIT licence.
- **Versioned protocol.** The extension and helper exchange a protocol version on `ping`. A different MAJOR version means the side panel asks the user to update. See [protocol.md](protocol.md).
- **YouTube's JavaScript challenges.** YouTube makes downloaders solve JavaScript challenges. The helper depends on `yt-dlp-ejs` (the solver) and `deno` (a JavaScript runtime installed from PyPI), so users don't install a runtime themselves.
- **Tags must override yt-dlp's.** `FFmpegMetadata` takes the title from yt-dlp's `track` field, so the helper's `SetTagsPP` sets `track`, `title`, `artist` and `album`, and drops the long video description. The source URL stays in the `comment` tag. Cover art is the thumbnail cropped to a square. yt-dlp derives a post-processor's display name by dropping the class name's last two characters, so custom post-processor names end in `PP`.
- **Nothing on stdout but messages.** In host mode stdout carries Native Messaging frames, so `sys.stdout` is pointed at stderr and yt-dlp's output goes through `logging`. A stray `print` can't corrupt the stream.
- **One host, concurrent requests.** The host reads requests on the main thread and runs search, download and scan on a thread pool, writing every frame under one lock. `ping` and `cancel` never wait behind a download. Cancelling sets an event that the yt-dlp progress hooks check; they raise yt-dlp's own `DownloadCancelled`, and only the files that download created are removed.
- **Registry code is tested where it runs.** The Windows-only registry adapter is excluded from coverage on other OSes with `coverage-conditional-plugin`, and the Windows CI job runs it against the real registry. Every OS still reaches 100%.
- **Search wording matters.** YouTube Music ranks `Artist Title` far better than `Title Artist`, which often surfaces covers. The extension searches `Artist Title` first, and only tries `Title Artist` when the best result is uncertain.
- **Matches are scored, not trusted.** `extension/src/lib/matching.ts` scores each result from 0 to 1: shared title words (ignoring upload noise like `(Official Video)`), the lead artist and guests, songs over videos, and duration when known. Live, cover, remix, sped-up and similar versions lose points unless the wanted title asks for them, and so do guests the track doesn't credit (`feat. Justin Bieber & Tems` is a different version of `Essence`). A best score of 0.75 or more is used as is; anything lower is flagged for the user to check.
- **Buttons follow Spotify's redraws.** Spotify builds its page with scripts and reuses rows as you scroll, so the content script watches the page (`MutationObserver`, at most one scan every 150 ms) and moves each button to the song its row now shows. It asks the background worker once per new song whether that song is new, in the crate or already in the library, and asks again when either changes. Songs keep Spotify's duration, which helps matching.
- **Song names follow the DJ's format.** The parser accepts `(feat. X)`, `(ft. X)`, `(featuring X)` and Spotify's `(with X)`, and writes them all back as `(feat. X)`, so file names are consistent. Artists are split on commas only, because `&` is often part of a name.
- **The crate lives in the background worker.** `CrateService` (`extension/src/background/crateService.ts`) is the only thing that changes the crate. It runs up to 3 searches and 2 downloads at a time and saves the crate to `chrome.storage.local`, merging bursts of progress into a few writes. The side panel sends commands and re-renders from storage change events, so downloads carry on when the panel is closed. If the worker restarts mid-download, interrupted songs go back to "matched".
- **Uncertain matches are the user's call.** When **Download all** would include matches below the confidence threshold, the side panel asks first: download everything, skip the uncertain ones, or cancel. Skipping sends the IDs of the confident songs only.
- **The library is the history of songs you have.** `LibraryService` (`extension/src/background/libraryService.ts`) records every finished download, and **Scan folder** syncs it with the output folder through the helper's `scan`. Scanned songs that disappear from the folder are dropped; downloads stay in the history. Entries live in IndexedDB, one record per song, so a download or scan writes only what changed; the service keeps them in memory for searching. After each change it bumps `libraryVersion` in `chrome.storage.local`, which the side panel watches to refresh.
- **Duplicates by key, lookalikes by base title.** Import skips songs whose `trackKey` (title and artists, ignoring case, accents, punctuation, artist order and `feat.`) is already in the library, and flags songs that share an artist and a base title (the title without brackets or a `-` suffix) as possibly another version. **Download again** in History bypasses the check.
- **The background worker owns the helper connection.** `HelperConnection` (`extension/src/lib/helper.ts`) opens the port on first use, matches replies to requests by `requestId`, and closes the port after 30 seconds with nothing in flight. An open native port keeps the service worker alive, so closing it lets both the helper and the worker sleep. When the port drops, Chrome's `lastError` tells the side panel whether the helper is missing, blocked, or crashed.
- **Chrome is passed in, not imported.** Code in `src/` takes the small part of `chrome` it uses as an interface (`NativePort`, `BackgroundChrome`, `PanelChrome`), so it's unit-tested with fakes and each entrypoint is a line or two.
- **Helper input is untrusted.** The helper accepts YouTube video IDs, never arbitrary URLs, and makes sure every output path stays inside the configured folder.

## Testing strategy

| Layer                           | Tooling                                              | Coverage rule                                   |
| ------------------------------- | ---------------------------------------------------- | ----------------------------------------------- |
| Extension logic and UI (`src/`) | Vitest, Testing Library, jsdom                       | 100%, enforced                                  |
| Extension glue (`entrypoints/`) | Playwright, running the built extension in Chromium  | E2E tests; excluded from unit coverage          |
| Helper                          | pytest, with yt-dlp, ytmusicapi and subprocess faked | 100% with branches, on Linux, macOS and Windows |

E2E tests register a **fake helper** (`extension/e2e/fake-helper.js`) that returns canned responses. It's registered in the test browser's own profile, `<user-data-dir>/NativeMessagingHosts`, which Chromium reads on Linux, so tests never touch your real browser setup. The Spotify button's tests serve a local copy of Spotify's page structure (`extension/e2e/fixtures/spotify-mock.html`) at the open.spotify.com address, so CI never talks to Spotify or YouTube.
