"""Register (and unregister) the helper as a Native Messaging host for Chromium browsers.

* Linux and macOS: a JSON manifest in each browser's ``NativeMessagingHosts`` folder.
* Windows: one manifest in the helper's data folder, plus a per-user registry key
  per browser pointing at it (no administrator rights needed).

https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging#native-messaging-host-location
"""

import json
import os
import shutil
import sys
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

from cratedigger_helper.errors import HelperError, NotFoundError
from cratedigger_helper.paths import config_home, data_dir

HOST_NAME = "com.cratedigger.helper"
EXTENSION_ID = "aoebllkjmoebbillpmigofagijhhcjph"
"""Pinned via manifest.key in extension/wxt.config.ts."""
ALLOWED_ORIGIN = f"chrome-extension://{EXTENSION_ID}/"
EXECUTABLE_NAME = "cratedigger-helper"


@dataclass(frozen=True)
class Browser:
    """Where one Chromium-based browser looks for Native Messaging hosts."""

    name: str
    linux_dir: str
    """Under ``~/.config``."""
    mac_dir: str
    """Under ``~/Library/Application Support``."""
    windows_key: str
    """Under ``HKEY_CURRENT_USER``."""


BROWSERS = (
    Browser(
        "Google Chrome",
        "google-chrome",
        "Google/Chrome",
        r"Software\Google\Chrome\NativeMessagingHosts",
    ),
    Browser("Chromium", "chromium", "Chromium", r"Software\Chromium\NativeMessagingHosts"),
    Browser(
        "Brave",
        "BraveSoftware/Brave-Browser",
        "BraveSoftware/Brave-Browser",
        r"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts",
    ),
    Browser(
        "Microsoft Edge",
        "microsoft-edge",
        "Microsoft Edge",
        r"Software\Microsoft\Edge\NativeMessagingHosts",
    ),
)


class Registry(Protocol):
    """The registry operations the installer needs (Windows only)."""

    def set_default_value(self, key: str, value: str) -> None:
        r"""Create ``HKCU\key`` and set its default value."""

    def delete_key(self, key: str) -> bool:
        r"""Delete ``HKCU\key``; return whether it existed."""
        ...


@dataclass
class Environment:
    """Everything the installer reads from the machine (injectable for tests)."""

    platform: str = field(default_factory=lambda: sys.platform)
    home: Path = field(default_factory=Path.home)
    env: Mapping[str, str] = field(default_factory=lambda: dict(os.environ))
    registry: Registry | None = None


def manifest(executable: Path) -> dict[str, object]:
    """Build the host manifest Chrome reads."""
    return {
        "name": HOST_NAME,
        "description": "CrateDigger helper: searches, downloads and tags songs for the extension",
        "path": str(executable),
        "type": "stdio",
        "allowed_origins": [ALLOWED_ORIGIN],
    }


def install(executable: Path, environment: Environment | None = None) -> list[str]:
    """Register ``executable`` with every supported browser. Returns what was done."""
    env = environment or Environment()
    if not executable.is_file():
        msg = f"Helper executable not found: {executable}"
        raise NotFoundError(msg)
    content = json.dumps(manifest(executable), indent=2) + "\n"
    if env.platform == "win32":
        return _install_windows(content, env)
    done = []
    for folder in _unix_manifest_dirs(env):
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{HOST_NAME}.json"
        path.write_text(content, encoding="utf-8")
        done.append(f"Wrote {path}")
    return done


def uninstall(environment: Environment | None = None) -> list[str]:
    """Remove every registration ``install`` may have made. Returns what was done."""
    env = environment or Environment()
    done = []
    if env.platform == "win32":
        registry = _registry(env)
        for browser in BROWSERS:
            key = f"{browser.windows_key}\\{HOST_NAME}"
            if registry.delete_key(key):
                done.append(rf"Removed registry key HKCU\{key}")
        paths = [_windows_manifest_path(env)]
    else:
        paths = [
            folder / f"{HOST_NAME}.json" for folder in _unix_manifest_dirs(env, all_browsers=True)
        ]
    for path in paths:
        if path.is_file():
            path.unlink()
            done.append(f"Removed {path}")
    return done


def find_executable(
    argv0: str = sys.argv[0], which: Callable[[str], str | None] = shutil.which
) -> Path:
    """Find the installed ``cratedigger-helper`` command, so Chrome can start it."""
    candidate = Path(argv0)
    for path in (candidate, candidate.with_name(candidate.name + ".exe")):
        if path.name.startswith(EXECUTABLE_NAME) and path.is_file():
            return path.resolve()
    found = which(EXECUTABLE_NAME)
    if found:
        return Path(found).resolve()
    msg = f"Couldn't find the {EXECUTABLE_NAME} command. Pass its full path with --executable."
    raise HelperError(msg)


def _unix_manifest_dirs(env: Environment, *, all_browsers: bool = False) -> list[Path]:
    """Manifest folders for the browsers that are installed (Chrome's if none are)."""
    if env.platform == "darwin":
        base = env.home / "Library" / "Application Support"
        profiles = [base / b.mac_dir for b in BROWSERS]
    else:
        base = config_home(env.env, env.home)
        profiles = [base / b.linux_dir for b in BROWSERS]
    installed = profiles if all_browsers else [p for p in profiles if p.is_dir()]
    return [p / "NativeMessagingHosts" for p in (installed or profiles[:1])]


def _windows_manifest_path(env: Environment) -> Path:
    return data_dir("win32", env.env, env.home) / f"{HOST_NAME}.json"


def _install_windows(content: str, env: Environment) -> list[str]:
    registry = _registry(env)
    path = _windows_manifest_path(env)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    done = [f"Wrote {path}"]
    for browser in BROWSERS:
        key = f"{browser.windows_key}\\{HOST_NAME}"
        registry.set_default_value(key, str(path))
        done.append(rf"Set registry key HKCU\{key} ({browser.name})")
    return done


def _registry(env: Environment) -> Registry:
    return env.registry if env.registry is not None else WindowsRegistry()


class WindowsRegistry:  # pragma: no-cover-unless-windows
    """The real per-user registry. Only usable on Windows; tested by the Windows CI job."""

    def set_default_value(self, key: str, value: str) -> None:
        r"""Create ``HKCU\key`` and set its default value."""
        if sys.platform != "win32":
            raise OSError("The registry only exists on Windows")  # noqa: EM101, TRY003  # pragma: no-cover-if-windows
        import winreg  # noqa: PLC0415

        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, key, 0, winreg.KEY_SET_VALUE) as handle:
            winreg.SetValueEx(handle, "", 0, winreg.REG_SZ, value)

    def delete_key(self, key: str) -> bool:
        r"""Delete ``HKCU\key``; return whether it existed."""
        if sys.platform != "win32":
            raise OSError("The registry only exists on Windows")  # noqa: EM101, TRY003  # pragma: no-cover-if-windows
        import winreg  # noqa: PLC0415

        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key)
        except FileNotFoundError:
            return False
        return True
