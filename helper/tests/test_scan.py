import json
import subprocess
from pathlib import Path
from typing import Any

import pytest

from cratedigger_helper.errors import NotFoundError
from cratedigger_helper.filename import Track
from cratedigger_helper.scan import ScannedFile, scan


def touch(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"")
    return path.resolve()


def with_ffprobe(_name: str) -> str | None:
    return "/usr/bin/ffprobe"


def without_ffprobe(_name: str) -> str | None:
    return None


class FakeRunner:
    """Answers ffprobe calls from a {file name: result} table."""

    def __init__(self, answers: dict[str, Any]) -> None:
        self.answers = answers
        self.commands: list[list[str]] = []

    def __call__(self, command: list[str], **_kwargs: Any) -> subprocess.CompletedProcess[str]:
        self.commands.append(command)
        answer = self.answers.get(Path(command[-1]).name)
        if isinstance(answer, BaseException):
            raise answer
        if isinstance(answer, tuple):
            code, stdout = answer
            return subprocess.CompletedProcess(command, code, stdout, "")
        stdout = json.dumps(answer) if answer is not None else "{}"
        return subprocess.CompletedProcess(command, 0, stdout, "")


def tags(**values: str) -> dict[str, Any]:
    return {"format": {"tags": values}}


def test_finds_audio_files_recursively_and_skips_the_rest(tmp_path: Path) -> None:
    a = touch(tmp_path / "Water - Tyla.mp3")
    b = touch(tmp_path / "Afro" / "Calm Down (feat. Selena Gomez) - Rema.FLAC")
    touch(tmp_path / "cover.jpg")
    touch(tmp_path / ".hidden.mp3")
    touch(tmp_path / ".Trash" / "Old - Song.mp3")
    (tmp_path / "folder.mp3").mkdir()

    result = scan(tmp_path, read_tags=False)

    assert result == [
        ScannedFile(b, Track("Calm Down", ("Rema",), ("Selena Gomez",)), "filename"),
        ScannedFile(a, Track("Water", ("Tyla",)), "filename"),
    ]


def test_prefers_tags_when_title_and_artist_are_present(tmp_path: Path) -> None:
    tagged = touch(tmp_path / "track01.mp3")
    upper = touch(tmp_path / "track02.flac")
    partial = touch(tmp_path / "Partial - Tags.mp3")
    runner = FakeRunner(
        {
            "track01.mp3": tags(title="Calm Down (feat. Selena Gomez)", artist="Rema"),
            "track02.flac": tags(TITLE="Water", ARTIST="Tyla"),
            "Partial - Tags.mp3": tags(title="Only a title", artist="  "),
        }
    )

    result = scan(tmp_path, run=runner, which=with_ffprobe)

    assert result == [
        ScannedFile(partial, Track("Partial", ("Tags",)), "filename"),
        ScannedFile(tagged, Track("Calm Down", ("Rema",), ("Selena Gomez",)), "tags"),
        ScannedFile(upper, Track("Water", ("Tyla",)), "tags"),
    ]
    assert runner.commands[0][0] == "/usr/bin/ffprobe"
    assert runner.commands[0][-1] == str(partial)


@pytest.mark.parametrize(
    "answer",
    [
        (1, ""),
        (0, "not json"),
        ["not", "a", "dict"],
        {"format": "nope"},
        {"format": {"tags": "nope"}},
        {"format": {"tags": {"title": 5, "artist": "A"}}},
        OSError("ffprobe crashed"),
        subprocess.TimeoutExpired("ffprobe", 15),
    ],
)
def test_falls_back_to_file_name_when_tags_are_unusable(tmp_path: Path, answer: object) -> None:
    path = touch(tmp_path / "Water - Tyla.mp3")
    result = scan(tmp_path, run=FakeRunner({"Water - Tyla.mp3": answer}), which=with_ffprobe)
    assert result == [ScannedFile(path, Track("Water", ("Tyla",)), "filename")]


def test_works_without_ffprobe(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    path = touch(tmp_path / "Water - Tyla.mp3")
    runner = FakeRunner({})
    result = scan(tmp_path, run=runner, which=without_ffprobe)
    assert result == [ScannedFile(path, Track("Water", ("Tyla",)), "filename")]
    assert runner.commands == []
    assert "ffprobe not found" in caplog.text


def test_rejects_missing_folder(tmp_path: Path) -> None:
    with pytest.raises(NotFoundError):
        scan(tmp_path / "missing")
