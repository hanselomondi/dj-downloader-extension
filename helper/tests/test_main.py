import io
import json
import logging
from pathlib import Path
from typing import Any

import pytest

from cratedigger_helper import PROTOCOL_VERSION, __version__
from cratedigger_helper.download import DownloadRequest, DownloadResult, ProgressCallback
from cratedigger_helper.errors import NotFoundError
from cratedigger_helper.filename import Track
from cratedigger_helper.main import EXIT_ERROR, EXIT_OK, main
from cratedigger_helper.scan import ScannedFile
from cratedigger_helper.search import SearchResult

RESULTS = [
    SearchResult(
        "aaaaaaaaaaa", "Calm Down", ("Rema", "Selena Gomez"), 239, "https://img", "Rave", "song"
    ),
    SearchResult("bbbbbbbbbbb", "Mystery", (), None, None, None, "video"),
]


def run(argv: list[str]) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    code = main(argv, stdout=out, stderr=err)
    return code, out.getvalue(), err.getvalue()


def test_version_flag_reports_package_and_protocol(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc:
        main(["--version"])
    assert exc.value.code == 0
    out = capsys.readouterr().out
    assert __version__ in out
    assert f"protocol {PROTOCOL_VERSION}" in out


def test_no_command_prints_help() -> None:
    code, out, _ = run([])
    assert code == EXIT_OK
    assert "search" in out
    assert "download" in out


def test_uses_real_streams_by_default(capsys: pytest.CaptureFixture[str]) -> None:
    assert main([]) == EXIT_OK
    assert "Local helper for the CrateDigger" in capsys.readouterr().out


class TestSearch:
    @pytest.fixture(autouse=True)
    def fake_search(self, monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, int]]:
        calls: list[tuple[str, int]] = []

        def fake(query: str, limit: int = 5) -> list[SearchResult]:
            calls.append((query, limit))
            return RESULTS if query != "nothing" else []

        monkeypatch.setattr("cratedigger_helper.main.search", fake)
        return calls

    def test_table(self, fake_search: list[tuple[str, int]]) -> None:
        code, out, _ = run(["search", "calm down", "-n", "2"])
        assert code == EXIT_OK
        assert fake_search == [("calm down", 2)]
        assert out.splitlines() == [
            "1. Calm Down - Rema, Selena Gomez  [3:59, song]  id: aaaaaaaaaaa",
            "2. Mystery - unknown artist  [?:??, video]  id: bbbbbbbbbbb",
        ]

    def test_json(self) -> None:
        _, out, _ = run(["search", "calm down", "--json"])
        data = json.loads(out)
        assert data[0]["video_id"] == "aaaaaaaaaaa"
        assert data[0]["artists"] == ["Rema", "Selena Gomez"]

    def test_no_results(self) -> None:
        assert run(["search", "nothing"])[1] == "No results.\n"


class TestDownload:
    def test_builds_request_and_prints_path(
        self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
    ) -> None:
        seen: list[DownloadRequest] = []

        def fake(
            request: DownloadRequest, on_progress: ProgressCallback | None = None
        ) -> DownloadResult:
            seen.append(request)
            assert on_progress is not None
            for stage, pct in [
                ("downloading", 3.0),
                ("downloading", 7.0),
                ("downloading", 55.0),
                ("tagging", 100.0),
            ]:
                on_progress(stage, pct)  # type: ignore[arg-type]
            return DownloadResult(tmp_path / "out" / "x.mp3")

        monkeypatch.setattr("cratedigger_helper.main.download", fake)
        code, out, err = run(
            [
                "download",
                "P10w_ESJupM",
                "--title",
                " Calm Down ",
                "--artists",
                "Rema, Selena Gomez",
                "--feat",
                "Selena Gomez",
                "--album",
                "Rave",
                "-o",
                str(tmp_path / "out"),
                "-b",
                "192",
            ]
        )
        assert code == EXIT_OK
        assert out == f"{tmp_path / 'out' / 'x.mp3'}\n"
        assert err.splitlines() == ["downloading   0%", "downloading  50%", "tagging     100%"]
        assert (tmp_path / "out").is_dir()
        assert seen == [
            DownloadRequest(
                video_id="P10w_ESJupM",
                output_dir=tmp_path / "out",
                track=Track("Calm Down", ("Rema", "Selena Gomez"), ("Selena Gomez",)),
                format="mp3",
                bitrate_kbps=192,
                album="Rave",
            )
        ]

    def test_reports_skipped(self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
        def fake(_request: DownloadRequest, _on_progress: Any = None) -> DownloadResult:
            return DownloadResult(tmp_path / "x.mp3", skipped=True)

        monkeypatch.setattr("cratedigger_helper.main.download", fake)
        code, _, err = run(
            ["download", "P10w_ESJupM", "--title", "T", "--artists", "A", "-o", str(tmp_path)]
        )
        assert code == EXIT_OK
        assert "Already exists, skipped" in err


class TestScan:
    @pytest.fixture(autouse=True)
    def fake_scan(self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> list[bool]:
        calls: list[bool] = []

        def fake(_folder: Path, *, read_tags: bool = True) -> list[ScannedFile]:
            calls.append(read_tags)
            return [ScannedFile(tmp_path / "w.mp3", Track("Water", ("Tyla",)), "tags")]

        monkeypatch.setattr("cratedigger_helper.main.scan", fake)
        return calls

    def test_table(self, tmp_path: Path, fake_scan: list[bool]) -> None:
        code, out, _ = run(["scan", str(tmp_path), "--no-tags"])
        assert code == EXIT_OK
        assert fake_scan == [False]
        assert out.splitlines() == ["Water - Tyla  (tags: w.mp3)", "1 songs found."]

    def test_json(self, tmp_path: Path) -> None:
        _, out, _ = run(["scan", str(tmp_path), "--json"])
        assert json.loads(out) == [
            {
                "path": str(tmp_path / "w.mp3"),
                "source": "tags",
                "title": "Water",
                "artists": ["Tyla"],
                "featuring": [],
            }
        ]


def test_helper_errors_become_exit_code_1(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    def fake(_folder: Path, *, read_tags: bool = True) -> list[ScannedFile]:  # noqa: ARG001
        msg = "Folder doesn't exist: nowhere"
        raise NotFoundError(msg)

    monkeypatch.setattr("cratedigger_helper.main.scan", fake)
    code, out, err = run(["scan", str(tmp_path)])
    assert code == EXIT_ERROR
    assert out == ""
    assert err == "error: Folder doesn't exist: nowhere\n"


@pytest.mark.parametrize(
    ("flags", "level"), [([], logging.WARNING), (["-v"], logging.INFO), (["-vv"], logging.DEBUG)]
)
def test_verbosity(flags: list[str], level: int) -> None:
    run(flags)
    assert logging.getLogger().level == level


class TestChromeLaunch:
    def test_origin_argument_starts_the_host(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr("cratedigger_helper.main.run_host", lambda: 7)
        assert main(["chrome-extension://aoebllkjmoebbillpmigofagijhhcjph/"]) == 7

    def test_windows_parent_window_argument_is_tolerated(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr("cratedigger_helper.main.run_host", lambda: 0)
        assert main(["chrome-extension://x/", "--parent-window=1234"]) == 0

    def test_reads_sys_argv_by_default(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr("cratedigger_helper.main.run_host", lambda: 3)
        monkeypatch.setattr("sys.argv", ["cratedigger-helper", "chrome-extension://x/"])
        assert main() == 3


class TestInstall:
    def test_registers_this_command(self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
        exe = tmp_path / "cratedigger-helper"
        monkeypatch.setattr("cratedigger_helper.main.find_executable", lambda: exe)
        monkeypatch.setattr(
            "cratedigger_helper.main.install", lambda path: [f"Wrote manifest for {path}"]
        )
        monkeypatch.setattr("cratedigger_helper.main.shutil.which", lambda _n: "/usr/bin/ffmpeg")
        code, out, err = run(["install"])
        assert code == EXIT_OK
        assert out.splitlines() == [
            f"Wrote manifest for {exe}",
            f"Registered {exe}",
            "Restart Chrome completely for it to notice the helper.",
        ]
        assert err == ""

    def test_explicit_executable_and_missing_ffmpeg(
        self, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
    ) -> None:
        seen: list[Path] = []

        def fake_install(path: Path) -> list[str]:
            seen.append(path)
            return []

        monkeypatch.setattr("cratedigger_helper.main.install", fake_install)
        monkeypatch.setattr("cratedigger_helper.main.shutil.which", lambda _n: None)
        code, _, err = run(["install", "--executable", str(tmp_path / "x")])
        assert code == EXIT_OK
        assert seen == [(tmp_path / "x").resolve()]
        assert "ffmpeg isn't installed" in err

    def test_uninstall(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr("cratedigger_helper.main.uninstall", lambda: ["Removed a"])
        assert run(["uninstall"])[1] == "Removed a\n"
        monkeypatch.setattr("cratedigger_helper.main.uninstall", list)
        assert "Nothing to remove" in run(["uninstall"])[1]
