from pathlib import Path

import pytest

from cratedigger_helper.paths import augmented_path, config_home, data_dir, log_file

HOME = Path("/home/dj")


def test_config_home() -> None:
    assert config_home({}, HOME) == HOME / ".config"
    assert config_home({"XDG_CONFIG_HOME": "/cfg"}, HOME) == Path("/cfg")


@pytest.mark.parametrize(
    ("platform", "env", "expected_data", "expected_log"),
    [
        (
            "linux",
            {},
            HOME / ".local/state/cratedigger",
            HOME / ".local/state/cratedigger/helper.log",
        ),
        (
            "linux",
            {"XDG_STATE_HOME": "/state"},
            Path("/state/cratedigger"),
            Path("/state/cratedigger/helper.log"),
        ),
        (
            "darwin",
            {},
            HOME / "Library/Application Support/CrateDigger",
            HOME / "Library/Logs/CrateDigger/helper.log",
        ),
        (
            "win32",
            {"LOCALAPPDATA": "/appdata"},
            Path("/appdata/CrateDigger"),
            Path("/appdata/CrateDigger/helper.log"),
        ),
        (
            "win32",
            {},
            HOME / "AppData/Local/CrateDigger",
            HOME / "AppData/Local/CrateDigger/helper.log",
        ),
    ],
)
def test_data_dir_and_log_file(
    platform: str, env: dict[str, str], expected_data: Path, expected_log: Path
) -> None:
    assert data_dir(platform, env, HOME) == expected_data
    assert log_file(platform, env, HOME) == expected_log


@pytest.mark.parametrize(
    ("current", "platform", "expected"),
    [
        ("/usr/bin:/bin", "darwin", "/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin"),
        ("/usr/local/bin::/usr/bin", "darwin", "/usr/local/bin:/usr/bin:/opt/homebrew/bin"),
        ("/usr/bin:/bin", "linux", "/usr/bin:/bin"),
        (r"C:\Windows", "win32", r"C:\Windows"),
    ],
)
def test_augmented_path(current: str, platform: str, expected: str) -> None:
    assert augmented_path(current, platform) == expected
