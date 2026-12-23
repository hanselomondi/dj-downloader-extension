# Installing CrateDigger

CrateDigger has two parts, and you need both:

| Part                 | What it is                                           | Why it's needed                                                                                            |
| -------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Chrome extension** | The side panel and the **+ Crate** button on Spotify | What you see and click                                                                                     |
| **Helper**           | A small program that runs in the background          | Chrome extensions can't download and convert audio on their own, so the extension asks the helper to do it |

Chrome starts the helper automatically when the extension needs it. You never open it yourself.

> **Status:** CrateDigger is in early development. The helper's `install` command arrives in **v0.3.0** and the full download flow in **v0.5.0**. Until then, these steps describe how installation will work.

- [Linux and macOS](#linux-and-macos)
- [Windows](#windows)
- [Updating](#updating)
- [Uninstalling](#uninstalling)
- [Troubleshooting](#troubleshooting)

---

## Linux and macOS

### 1. Prerequisites

| You need                                                  | Check             | Install                                                                                                       |
| --------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------- |
| Google Chrome or Chromium                                 | —                 | [google.com/chrome](https://www.google.com/chrome/)                                                           |
| **uv**, which installs the helper and the Python it needs | `uv --version`    | `curl -LsSf https://astral.sh/uv/install.sh \| sh`                                                            |
| **ffmpeg**, which converts audio to MP3                   | `ffmpeg -version` | Debian/Ubuntu: `sudo apt install ffmpeg`<br>Fedora: `sudo dnf install ffmpeg`<br>macOS: `brew install ffmpeg` |

You don't need to install Python yourself: uv downloads a suitable version if your system doesn't have one.

### 2. Install the helper

Download the latest helper wheel (`cratedigger_helper-X.Y.Z-py3-none-any.whl`) from the [Releases page](https://github.com/hanselomondi/dj-downloader-extension/releases), then run:

```bash
uv tool install ~/Downloads/cratedigger_helper-X.Y.Z-py3-none-any.whl
cratedigger-helper install
```

`cratedigger-helper install` registers the helper with Chrome and Chromium so the extension is allowed to talk to it. It writes a small file called `com.cratedigger.helper.json` to:

- Linux: `~/.config/google-chrome/NativeMessagingHosts/` and `~/.config/chromium/NativeMessagingHosts/`
- macOS: `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/` (and the Chromium equivalent)

If the `cratedigger-helper` command isn't found, run `uv tool update-shell`, open a new terminal and try again.

### 3. Install the extension

1. Download `cratedigger-extension-vX.Y.Z.zip` from the same release and **unzip it** to a folder you'll keep, e.g. `~/Applications/cratedigger-extension`. Chrome loads the extension from this folder, so don't delete it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped folder.
5. Pin CrateDigger from the puzzle-piece menu so its icon stays in the toolbar.

### 4. Check it works

Click the CrateDigger icon to open the side panel, go to **Settings** and confirm it shows **Helper connected**. Choose your output folder and you're ready.

---

## Windows

### 1. Prerequisites

Open **PowerShell** (press Start, type _PowerShell_, press Enter) and check or install each item:

| You need                                                  | Check             | Install                                                                               |
| --------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------- |
| Google Chrome                                             | —                 | [google.com/chrome](https://www.google.com/chrome/)                                   |
| **uv**, which installs the helper and the Python it needs | `uv --version`    | `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 \| iex"` |
| **ffmpeg**, which converts audio to MP3                   | `ffmpeg -version` | `winget install Gyan.FFmpeg`                                                          |

After installing, **close and reopen PowerShell** so the new commands are found.

### 2. Install the helper

Download the latest helper wheel (`cratedigger_helper-X.Y.Z-py3-none-any.whl`) from the [Releases page](https://github.com/hanselomondi/dj-downloader-extension/releases), then run:

```powershell
uv tool install "$env:USERPROFILE\Downloads\cratedigger_helper-X.Y.Z-py3-none-any.whl"
cratedigger-helper install
```

On Windows, `cratedigger-helper install`:

- writes `com.cratedigger.helper.json` and a small launcher (`cratedigger-helper.bat`) to `%LOCALAPPDATA%\CrateDigger\`
- adds a registry entry for your user only, so no administrator rights are needed: `HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\com.cratedigger.helper`

If `cratedigger-helper` isn't recognised, run `uv tool update-shell`, reopen PowerShell and try again.

### 3. Install the extension

1. Download `cratedigger-extension-vX.Y.Z.zip` from the same release, right-click it and choose **Extract All…** to a folder you'll keep, e.g. `C:\Users\<you>\CrateDigger\extension`. Don't delete it afterwards.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the extracted folder.
5. Pin CrateDigger from the puzzle-piece menu.

Chrome may show a banner about developer-mode extensions when it starts. That's expected for extensions installed this way; click **Keep** or close it.

### 4. Check it works

Click the CrateDigger icon, open **Settings** and confirm it shows **Helper connected**.

---

## Updating

1. Install the new helper over the old one with `uv tool install --force <new wheel>`, then run `cratedigger-helper install` again.
2. Unzip the new extension **into the same folder** (replacing the old files), then click the reload icon ↻ on CrateDigger's card in `chrome://extensions`.

Your crate and history are kept. Both parts should be the same version; the Settings tab warns you if they don't match.

## Uninstalling

```bash
cratedigger-helper uninstall    # removes the Chrome registration (and the registry entry on Windows)
uv tool uninstall cratedigger-helper
```

Then click **Remove** on CrateDigger in `chrome://extensions`. Your downloaded music isn't touched.

## Troubleshooting

| Symptom                                       | Fix                                                                                                                                                                  |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settings says **Helper not found**            | Run `cratedigger-helper install` again, then restart Chrome completely (all windows)                                                                                 |
| **Helper outdated** or **Extension outdated** | Update both parts to the same release (see [Updating](#updating))                                                                                                    |
| Downloads fail with _ffmpeg not found_        | Install ffmpeg (see prerequisites), then restart Chrome                                                                                                              |
| Downloads suddenly fail for every song        | YouTube changed something. Update the helper to the latest release, which includes a newer download engine                                                           |
| No **+ Crate** buttons on Spotify             | The buttons only appear on the web player at [open.spotify.com](https://open.spotify.com) in Chrome, not in the Spotify desktop app. Reload the tab after installing |

Still stuck? [Open an issue](https://github.com/hanselomondi/dj-downloader-extension/issues/new/choose) with your operating system, the versions shown in Settings, and what you tried.
