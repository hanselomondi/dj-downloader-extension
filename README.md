<p align="center">
  <strong>🎧 CrateDigger</strong><br>
  Collect songs while you listen. Get them back as properly named, tagged MP3s.
</p>

<p align="center">
  <a href="https://github.com/hanselomondi/dj-downloader-extension/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/hanselomondi/dj-downloader-extension/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/hanselomondi/dj-downloader-extension/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/hanselomondi/dj-downloader-extension?include_prereleases"></a>
  <img alt="Coverage 100%" src="https://img.shields.io/badge/coverage-100%25-brightgreen">
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-blue"></a>
</p>

## The problem

Many DJs build their library by finding songs on Spotify and downloading them as MP3s from YouTube. Done by hand, every song goes through the same steps:

1. Listen to a Spotify playlist and note the songs you like.
2. Write them down, e.g. `Calm Down (feat. Selena Gomez) - Rema`.
3. Search YouTube Music for each one and copy its link.
4. Paste each link into a downloader website full of ads and redirects.
5. Rename every downloaded file to match your list.

Twenty songs means a hundred small, repetitive tasks, and it's easy to get the wrong version of a song or download one you already have.

## What CrateDigger does

CrateDigger is a Chrome extension that turns steps 2–5 into a few clicks:

- **Collect while you listen.** A **+ Crate** button appears next to songs on the Spotify web player. Or paste the Markdown list you already keep.
- **Know what you already have.** Songs already in your crate, already downloaded or already in your music folder are flagged before you add them again.
- **Match all.** Every song is found on YouTube Music at once. Matches that look wrong (an extended mix, a lyric video, a live version) are highlighted so you can pick another.
- **Download all.** One click downloads everything in the background, with progress for each song.
- **Ready for your DJ software.** Files arrive named `Song (feat. Artist) - Artist1, Artist2.mp3` with title, artist and cover art tags, ready for Rekordbox, Serato or VirtualDJ.

CrateDigger never asks for your Spotify password. It only reads song names from the Spotify page you're already looking at.

## Screenshots

![Recording: adding a song from Spotify, then matching and downloading it in the CrateDigger side panel](docs/screenshots/hero.gif)

![CrateDigger side panel with two songs matched and ready to download](docs/screenshots/side-panel.png)

![CrateDigger's + Crate buttons on a Spotify playlist](docs/screenshots/spotify-button.png)

## Getting started

CrateDigger has two parts: the **Chrome extension** you interact with, and a small **helper** program on your computer that does the downloading. Both install in a few minutes.

➡️ **[Installation guide (Linux, macOS and Windows)](docs/installation.md)**

## Responsible use

CrateDigger is meant for building a personal library from music you have the right to download. Downloading from YouTube may break [YouTube's Terms of Service](https://www.youtube.com/t/terms) and, depending on the content and where you live, copyright law. You're responsible for how you use it. Support the artists you play: buy their music where you can.

For the same reason, CrateDigger isn't in the Chrome Web Store, whose policies don't allow YouTube downloaders. You install it directly from a release instead; the guide shows how.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) to get started, and please follow the [Code of Conduct](CODE_OF_CONDUCT.md). If you're curious how it works inside, start with the [architecture overview](docs/architecture.md).

## Licence

[MIT](LICENSE) © Hansel Omondi and CrateDigger contributors.
