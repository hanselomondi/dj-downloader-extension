"""Per-platform locations.

Pure functions of (platform, environment, home), so they're testable on any OS.
"""

from collections.abc import Mapping
from pathlib import Path

APP_DIR_NAME = "CrateDigger"

# Chrome launched from the macOS Dock gets a minimal PATH without Homebrew,
# so ffmpeg wouldn't be found when Chrome starts the helper.
_MAC_EXTRA_PATH = ("/opt/homebrew/bin", "/usr/local/bin")


def config_home(env: Mapping[str, str], home: Path) -> Path:
    """``$XDG_CONFIG_HOME`` or ``~/.config`` (Linux)."""
    return Path(env.get("XDG_CONFIG_HOME") or home / ".config")


def data_dir(platform: str, env: Mapping[str, str], home: Path) -> Path:
    """Where the helper keeps its own files (Windows host manifest, logs)."""
    if platform == "win32":
        return Path(env.get("LOCALAPPDATA") or home / "AppData" / "Local") / APP_DIR_NAME
    if platform == "darwin":
        return home / "Library" / "Application Support" / APP_DIR_NAME
    return Path(env.get("XDG_STATE_HOME") or home / ".local" / "state") / APP_DIR_NAME.lower()


def log_file(platform: str, env: Mapping[str, str], home: Path) -> Path:
    """Return the helper's log file, where users can look when something goes wrong."""
    if platform == "darwin":
        return home / "Library" / "Logs" / APP_DIR_NAME / "helper.log"
    return data_dir(platform, env, home) / "helper.log"


def augmented_path(current: str, platform: str) -> str:
    """``PATH`` with the usual Homebrew folders appended on macOS."""
    if platform != "darwin":
        return current
    parts = [p for p in current.split(":") if p]
    parts += [extra for extra in _MAC_EXTRA_PATH if extra not in parts]
    return ":".join(parts)
