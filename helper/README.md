# cratedigger-helper

The local helper program for the [CrateDigger](https://github.com/hanselomondi/dj-downloader-extension) Chrome extension. The extension asks it to search YouTube Music, download songs, convert them to MP3 and tag them.

When Chrome starts it (with the extension's origin as the first argument), it runs as a [Native Messaging host](https://github.com/hanselomondi/dj-downloader-extension/blob/main/docs/protocol.md) instead of a CLI.

See the [installation guide](https://github.com/hanselomondi/dj-downloader-extension/blob/main/docs/installation.md) for setup. It needs **ffmpeg** on your `PATH`.

## Command line

The helper also works on its own from a terminal:

```bash
# Find a song. Artist first works best.
cratedigger-helper search "Rema Calm Down"
#  1. Calm Down - Rema  [3:40, song]  id: TG5nGZOmE-w
#  …

# Download it as a named, tagged MP3 (title, artists, cover art)
cratedigger-helper download TG5nGZOmE-w \
  --title "Calm Down" --artists "Rema, Selena Gomez" --feat "Selena Gomez" \
  -o ~/Music/Crate
#  → ~/Music/Crate/Calm Down (feat. Selena Gomez) - Rema, Selena Gomez.mp3

# List the songs already in a folder (reads tags, falls back to file names)
cratedigger-helper scan ~/Music/Crate
```

| Command | Useful options |
| --- | --- |
| `search QUERY` | `-n/--limit 1-10`, `--json` |
| `download VIDEO_ID --title T --artists "A, B"` | `--feat "C"`, `--album`, `-o/--out DIR`, `-f/--format` (mp3 or mp4), `-b/--bitrate` (128, 192, 256 or 320) |
| `scan FOLDER` | `--no-tags` (file names only, faster), `--json` |
| `install` | `--executable PATH` (default: this command). Registers the helper with Chrome, Chromium, Brave and Edge |
| `uninstall` | Removes that registration |

Add `-v` (or `-vv`) before the command for more logging. A file that already exists isn't downloaded again. Errors print `error: …` and exit with status 1.

YouTube's audio is around 128–160 kbps to begin with. Converting to 320 kbps MP3 avoids losing more quality, but can't add any back.
