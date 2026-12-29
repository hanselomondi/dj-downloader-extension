import json
import sys
import uuid
from pathlib import Path

import pytest

from cratedigger_helper.errors import HelperError, NotFoundError
from cratedigger_helper.install import (
    ALLOWED_ORIGIN,
    BROWSERS,
    HOST_NAME,
    Environment,
    WindowsRegistry,
    find_executable,
    install,
    manifest,
    uninstall,
)


class FakeRegistry:
    def __init__(self) -> None:
        self.keys: dict[str, str] = {}

    def set_default_value(self, key: str, value: str) -> None:
        self.keys[key] = value

    def delete_key(self, key: str) -> bool:
        return self.keys.pop(key, None) is not None


@pytest.fixture
def executable(tmp_path: Path) -> Path:
    path = tmp_path / "bin" / "cratedigger-helper"
    path.parent.mkdir()
    path.write_text("#!/bin/sh\n")
    return path


def test_manifest_only_allows_our_extension(executable: Path) -> None:
    data = manifest(executable)
    assert data["name"] == HOST_NAME
    assert data["type"] == "stdio"
    assert data["path"] == str(executable)
    assert data["allowed_origins"] == [ALLOWED_ORIGIN]
    assert ALLOWED_ORIGIN == "chrome-extension://aoebllkjmoebbillpmigofagijhhcjph/"


class TestLinux:
    def test_installs_for_browsers_that_are_present(self, tmp_path: Path, executable: Path) -> None:
        config = tmp_path / "config"
        (config / "google-chrome").mkdir(parents=True)
        (config / "BraveSoftware" / "Brave-Browser").mkdir(parents=True)
        env = Environment(platform="linux", home=tmp_path, env={"XDG_CONFIG_HOME": str(config)})

        done = install(executable, env)

        chrome = config / "google-chrome" / "NativeMessagingHosts" / f"{HOST_NAME}.json"
        brave = (
            config
            / "BraveSoftware"
            / "Brave-Browser"
            / "NativeMessagingHosts"
            / f"{HOST_NAME}.json"
        )
        assert done == [f"Wrote {chrome}", f"Wrote {brave}"]
        assert json.loads(chrome.read_text())["path"] == str(executable)
        assert not (config / "chromium").exists()

    def test_falls_back_to_chrome_when_no_browser_folder_exists(
        self, tmp_path: Path, executable: Path
    ) -> None:
        env = Environment(platform="linux", home=tmp_path, env={})
        install(executable, env)
        assert (
            tmp_path / ".config" / "google-chrome" / "NativeMessagingHosts" / f"{HOST_NAME}.json"
        ).is_file()

    def test_uninstall_removes_from_every_browser(self, tmp_path: Path, executable: Path) -> None:
        env = Environment(platform="linux", home=tmp_path, env={})
        (tmp_path / ".config" / "chromium").mkdir(parents=True)
        install(executable, env)
        manifest_path = (
            tmp_path / ".config" / "chromium" / "NativeMessagingHosts" / f"{HOST_NAME}.json"
        )
        assert manifest_path.is_file()

        assert uninstall(env) == [f"Removed {manifest_path}"]
        assert not manifest_path.exists()
        assert uninstall(env) == []


def test_macos_uses_application_support(tmp_path: Path, executable: Path) -> None:
    support = tmp_path / "Library" / "Application Support"
    (support / "Microsoft Edge").mkdir(parents=True)
    env = Environment(platform="darwin", home=tmp_path, env={})
    [done] = install(executable, env)
    assert (
        done == f"Wrote {support / 'Microsoft Edge' / 'NativeMessagingHosts' / f'{HOST_NAME}.json'}"
    )


class TestWindows:
    def test_writes_manifest_and_registry_keys(self, tmp_path: Path, executable: Path) -> None:
        registry = FakeRegistry()
        env = Environment(
            platform="win32",
            home=tmp_path,
            env={"LOCALAPPDATA": str(tmp_path / "AppData")},
            registry=registry,
        )

        done = install(executable, env)

        manifest_path = tmp_path / "AppData" / "CrateDigger" / f"{HOST_NAME}.json"
        assert done[0] == f"Wrote {manifest_path}"
        assert len(done) == 1 + len(BROWSERS)
        assert registry.keys == {
            f"{b.windows_key}\\{HOST_NAME}": str(manifest_path) for b in BROWSERS
        }
        assert json.loads(manifest_path.read_text())["allowed_origins"] == [ALLOWED_ORIGIN]

    def test_uninstall(self, tmp_path: Path, executable: Path) -> None:
        registry = FakeRegistry()
        env = Environment(platform="win32", home=tmp_path, env={}, registry=registry)
        install(executable, env)
        done = uninstall(env)
        assert registry.keys == {}
        assert len(done) == len(BROWSERS) + 1
        assert done[-1].startswith("Removed ")
        assert uninstall(env) == []


def test_install_requires_the_executable(tmp_path: Path) -> None:
    with pytest.raises(NotFoundError):
        install(tmp_path / "missing", Environment(platform="linux", home=tmp_path, env={}))


def test_default_environment_is_this_machine() -> None:
    env = Environment()
    assert env.platform == sys.platform
    assert env.home == Path.home()
    assert env.registry is None


class TestFindExecutable:
    def test_uses_the_running_command(self, executable: Path) -> None:
        assert find_executable(str(executable), which=lambda _n: None) == executable.resolve()

    def test_adds_exe_on_windows(self, tmp_path: Path) -> None:
        exe = tmp_path / "cratedigger-helper.exe"
        exe.write_text("")
        assert (
            find_executable(str(tmp_path / "cratedigger-helper"), which=lambda _n: None)
            == exe.resolve()
        )

    def test_falls_back_to_path_lookup(self, executable: Path) -> None:
        assert (
            find_executable("/usr/lib/python3/pytest", which=lambda _n: str(executable))
            == executable.resolve()
        )

    def test_explains_when_not_found(self) -> None:
        with pytest.raises(HelperError, match="--executable"):
            find_executable("python", which=lambda _n: None)


@pytest.mark.skipif(sys.platform != "win32", reason="the real registry only exists on Windows")
def test_real_windows_registry_round_trip() -> None:
    registry = WindowsRegistry()
    key = rf"Software\CrateDiggerTests\{uuid.uuid4()}"
    registry.set_default_value(key, r"C:\x.json")
    assert registry.delete_key(key) is True
    assert registry.delete_key(key) is False


@pytest.mark.skipif(sys.platform == "win32", reason="checks the guard on other OSes")
def test_real_registry_refuses_outside_windows() -> None:
    registry = WindowsRegistry()
    with pytest.raises(OSError, match="only exists on Windows"):
        registry.set_default_value("Software\\x", "y")
    with pytest.raises(OSError, match="only exists on Windows"):
        registry.delete_key("Software\\x")
