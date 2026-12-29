import io
import logging
import struct
import sys
import threading
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest

from cratedigger_helper import PROTOCOL_VERSION, __version__
from cratedigger_helper.download import DownloadRequest, DownloadResult, Stage
from cratedigger_helper.errors import CancelledError, DownloadFailedError, NotFoundError
from cratedigger_helper.filename import Track
from cratedigger_helper.host import SCAN_PAGE_SIZE, Host, _configure_host_logging, run_host
from cratedigger_helper.protocol import encode_message, read_message
from cratedigger_helper.scan import ScannedFile
from cratedigger_helper.search import SearchResult

OUT_DIR = str(Path(__file__).resolve().parent)  # any absolute path that exists
RESULT = SearchResult("aaaaaaaaaaa", "Calm Down", ("Rema",), 239, "https://img", "Rave", "song")

Messages = list[dict[str, Any]]


def frames(*messages: dict[str, Any]) -> io.BytesIO:
    return io.BytesIO(b"".join(encode_message(m) for m in messages))


def decode(stdout: io.BytesIO) -> Messages:
    stdout.seek(0)
    out: Messages = []
    while (message := read_message(stdout)) is not None:
        out.append(message)
    return out


def by_request(messages: Messages, request_id: str) -> Messages:
    return [m for m in messages if m.get("requestId") == request_id or m.get("jobId") == request_id]


def never(*_args: Any, **_kwargs: Any) -> Any:
    msg = "should not be called"
    raise AssertionError(msg)


def serve(*messages: dict[str, Any], **collaborators: Any) -> tuple[int, Messages]:
    stdout = io.BytesIO()
    options: dict[str, Any] = {
        "search_fn": never,
        "download_fn": never,
        "scan_fn": never,
        "which": lambda _name: "/usr/bin/ffmpeg",
    }
    options.update(collaborators)
    code = Host(frames(*messages), stdout, **options).serve()
    return code, decode(stdout)


def download_msg(request_id: str = "d1", **overrides: Any) -> dict[str, Any]:
    message: dict[str, Any] = {
        "type": "download",
        "requestId": request_id,
        "videoId": "P10w_ESJupM",
        "outputDir": OUT_DIR,
        "title": "Calm Down",
        "artists": ["Rema", "Selena Gomez"],
        "featuring": ["Selena Gomez"],
    }
    message.update(overrides)
    return message


def test_ping_reports_versions_and_ffmpeg() -> None:
    code, out = serve({"type": "ping", "requestId": "p1"}, which=lambda _n: None)
    assert code == 0
    [pong] = out
    assert pong["type"] == "pong"
    assert pong["requestId"] == "p1"
    assert pong["helperVersion"] == __version__
    assert pong["protocolVersion"] == PROTOCOL_VERSION
    assert pong["ytDlpVersion"]
    assert pong["ffmpegAvailable"] is False


def test_search_returns_camel_case_results() -> None:
    calls: list[tuple[str, int]] = []

    def fake_search(query: str, limit: int) -> list[SearchResult]:
        calls.append((query, limit))
        return [RESULT]

    _, out = serve(
        {"type": "search", "requestId": "s1", "query": "Rema Calm Down", "limit": 3},
        search_fn=fake_search,
    )
    assert calls == [("Rema Calm Down", 3)]
    assert out == [
        {
            "type": "searchResults",
            "requestId": "s1",
            "results": [
                {
                    "videoId": "aaaaaaaaaaa",
                    "title": "Calm Down",
                    "artists": ["Rema"],
                    "durationSec": 239,
                    "thumbnailUrl": "https://img",
                    "album": "Rave",
                    "kind": "song",
                }
            ],
        }
    ]


@pytest.mark.parametrize(
    ("message", "match"),
    [
        ({"type": "search", "requestId": "s1"}, "query"),
        ({"type": "search", "requestId": "s1", "query": "q", "limit": 0}, "limit"),
        ({"type": "search", "requestId": "s1", "query": "q", "limit": "5"}, "integer"),
        ({"type": "search", "requestId": "s1", "query": "q", "limit": True}, "integer"),
        ({"type": "teleport", "requestId": "x1"}, "Unknown request type"),
        ({"type": "scan", "requestId": "x1", "outputDir": "relative/dir"}, "absolute"),
        ({"type": "scan", "requestId": "x1", "outputDir": OUT_DIR, "readTags": "yes"}, "readTags"),
        ({"type": "cancel", "requestId": "x1"}, "jobId"),
    ],
)
def test_invalid_requests_get_an_error(message: dict[str, Any], match: str) -> None:
    _, out = serve(message)
    [error] = out
    assert error["type"] == "error"
    assert error["requestId"] == message["requestId"]
    assert error["code"] == "invalid_request"
    assert match in error["message"]


@pytest.mark.parametrize("request_id", [None, "", 7, "x" * 101])
def test_requires_a_request_id(request_id: object) -> None:
    _, out = serve({"type": "ping", "requestId": request_id})
    assert out == [
        {
            "type": "error",
            "requestId": None,
            "code": "invalid_request",
            "message": "requestId must be a non-empty string",
        }
    ]


def test_helper_errors_keep_their_code() -> None:
    def missing(_folder: Path, *, read_tags: bool) -> list[ScannedFile]:  # noqa: ARG001
        msg = "Folder doesn't exist"
        raise NotFoundError(msg)

    _, out = serve({"type": "scan", "requestId": "x1", "outputDir": OUT_DIR}, scan_fn=missing)
    assert out == [
        {"type": "error", "requestId": "x1", "code": "not_found", "message": "Folder doesn't exist"}
    ]


def test_unexpected_errors_are_reported_as_internal() -> None:
    def broken(_query: str, limit: int) -> list[SearchResult]:  # noqa: ARG001
        msg = "boom"
        raise RuntimeError(msg)

    _, out = serve({"type": "search", "requestId": "s1", "query": "q"}, search_fn=broken)
    assert out == [
        {
            "type": "error",
            "requestId": "s1",
            "code": "internal",
            "message": "Unexpected error: boom",
        }
    ]


class TestDownload:
    def test_progress_then_done(self) -> None:
        seen: list[DownloadRequest] = []

        def fake(
            request: DownloadRequest,
            on_progress: Callable[[Stage, float], None] | None = None,
            *,
            cancel: threading.Event | None = None,
        ) -> DownloadResult:
            assert on_progress is not None
            assert cancel is not None
            seen.append(request)
            for stage, pct in [
                ("downloading", 1.2),
                ("downloading", 1.9),
                ("downloading", 50.0),
                ("tagging", 100.0),
            ]:
                on_progress(stage, pct)  # type: ignore[arg-type]
            return DownloadResult(Path("/music/Calm Down.mp3"))

        _, out = serve(download_msg(album="Rave", bitrateKbps=192), download_fn=fake)
        assert seen == [
            DownloadRequest(
                video_id="P10w_ESJupM",
                output_dir=Path(OUT_DIR),
                track=Track("Calm Down", ("Rema", "Selena Gomez"), ("Selena Gomez",)),
                format="mp3",
                bitrate_kbps=192,
                album="Rave",
            )
        ]
        assert out == [
            {"type": "progress", "jobId": "d1", "stage": "downloading", "percent": 1},
            {"type": "progress", "jobId": "d1", "stage": "downloading", "percent": 50},
            {"type": "progress", "jobId": "d1", "stage": "tagging", "percent": 100},
            {
                "type": "done",
                "requestId": "d1",
                "jobId": "d1",
                "path": str(Path("/music/Calm Down.mp3")),
                "skipped": False,
            },
        ]

    def test_cancel_stops_a_running_job(self) -> None:
        started = threading.Event()

        def slow(
            _request: DownloadRequest, _on_progress: Any = None, *, cancel: threading.Event
        ) -> DownloadResult:
            started.set()
            assert cancel.wait(timeout=5), "cancel never arrived"
            msg = "Download cancelled"
            raise CancelledError(msg)

        _, out = serve(
            download_msg("d1"),
            {"type": "cancel", "requestId": "c1", "jobId": "d1"},
            {"type": "cancel", "requestId": "c2", "jobId": "unknown"},
            download_fn=slow,
        )
        assert started.is_set()
        assert by_request(out, "c1") == [
            {"type": "cancelRequested", "requestId": "c1", "jobId": "d1", "found": True}
        ]
        assert by_request(out, "c2") == [
            {"type": "cancelRequested", "requestId": "c2", "jobId": "unknown", "found": False}
        ]
        assert [m for m in out if m["type"] == "error"] == [
            {
                "type": "error",
                "requestId": "d1",
                "jobId": "d1",
                "code": "cancelled",
                "message": "Download cancelled",
            }
        ]

    def test_closing_the_pipe_cancels_running_jobs_and_rejects_duplicates(self) -> None:
        def wait_for_cancel(
            _request: DownloadRequest, _on_progress: Any = None, *, cancel: threading.Event
        ) -> DownloadResult:
            assert cancel.wait(timeout=5)
            msg = "Download cancelled"
            raise CancelledError(msg)

        _, out = serve(download_msg("d1"), download_msg("d1"), download_fn=wait_for_cancel)
        codes = [m["code"] for m in by_request(out, "d1")]
        assert sorted(codes) == ["cancelled", "invalid_request"]

    def test_failures_and_unexpected_errors(self) -> None:
        def fail(
            request: DownloadRequest,
            _on_progress: Any = None,
            *,
            cancel: threading.Event,  # noqa: ARG001 - name fixed by the protocol
        ) -> DownloadResult:
            if request.track.title == "Bad":
                msg = "Video unavailable"
                raise DownloadFailedError(msg)
            msg = "disk on fire"
            raise OSError(msg)

        _, out = serve(download_msg("d1", title="Bad"), download_msg("d2"), download_fn=fail)
        assert by_request(out, "d1") == [
            {
                "type": "error",
                "requestId": "d1",
                "jobId": "d1",
                "code": "download_failed",
                "message": "Video unavailable",
            }
        ]
        assert by_request(out, "d2") == [
            {
                "type": "error",
                "requestId": "d2",
                "jobId": "d2",
                "code": "internal",
                "message": "Unexpected error: disk on fire",
            }
        ]

    @pytest.mark.parametrize(
        ("overrides", "match"),
        [
            ({"format": "flac"}, "format"),
            ({"bitrateKbps": 999}, "bitrateKbps"),
            ({"album": 5}, "album"),
            ({"artists": []}, "at least one artist"),
            ({"artists": "Rema"}, "list of strings"),
            ({"featuring": [1]}, "list of strings"),
            ({"title": "  "}, "title"),
            ({"videoId": None}, "videoId"),
            ({"outputDir": "music"}, "absolute"),
        ],
    )
    def test_rejects_bad_fields(self, overrides: dict[str, Any], match: str) -> None:
        _, out = serve(download_msg("d1", **overrides))
        [error] = out
        assert error["code"] == "invalid_request"
        assert error["jobId"] == "d1"
        assert match in error["message"]

    def test_defaults_and_empty_album(self) -> None:
        seen: list[DownloadRequest] = []

        def fake(
            request: DownloadRequest,
            _on_progress: Any = None,
            *,
            cancel: threading.Event,  # noqa: ARG001 - name fixed by the protocol
        ) -> DownloadResult:
            seen.append(request)
            return DownloadResult(Path("/x.mp4"), skipped=True)

        message = download_msg("d1", format="mp4", album="")
        del message["featuring"]
        _, out = serve(message, download_fn=fake)
        assert seen[0].format == "mp4"
        assert seen[0].bitrate_kbps == 320
        assert seen[0].album is None
        assert seen[0].track.featuring == ()
        assert out[-1]["skipped"] is True


class TestScan:
    def test_pages_large_results(self, tmp_path: Path) -> None:
        files = [
            ScannedFile(tmp_path / f"{i}.mp3", Track(f"Song {i}", ("A",)), "filename")
            for i in range(SCAN_PAGE_SIZE + 1)
        ]
        calls: list[bool] = []

        def fake(_folder: Path, *, read_tags: bool) -> list[ScannedFile]:
            calls.append(read_tags)
            return files

        _, out = serve(
            {"type": "scan", "requestId": "x1", "outputDir": OUT_DIR, "readTags": False},
            scan_fn=fake,
        )
        assert calls == [False]
        assert [len(m["files"]) for m in out] == [SCAN_PAGE_SIZE, 1]
        assert [m["done"] for m in out] == [False, True]
        assert out[1]["files"][0] == {
            "path": str(tmp_path / f"{SCAN_PAGE_SIZE}.mp3"),
            "title": f"Song {SCAN_PAGE_SIZE}",
            "artists": ["A"],
            "featuring": [],
            "source": "filename",
        }

    def test_empty_folder_still_sends_a_final_page(self) -> None:
        _, out = serve(
            {"type": "scan", "requestId": "x1", "outputDir": OUT_DIR},
            scan_fn=lambda _f, *, read_tags: [],  # noqa: ARG005 - keyword name fixed by the caller
        )
        assert out == [{"type": "scanResults", "requestId": "x1", "files": [], "done": True}]


def test_framing_error_is_reported_and_stops_the_host() -> None:
    stdout = io.BytesIO()
    garbage = io.BytesIO(struct.pack("=I", 3) + b"{}")
    code = Host(garbage, stdout, which=lambda _n: None).serve()
    assert code == 1
    [error] = decode(stdout)
    assert error["code"] == "invalid_request"
    assert error["requestId"] is None


@pytest.fixture
def restore_logging() -> Iterator[None]:
    root = logging.getLogger()
    saved = (root.handlers[:], root.level)
    yield
    for handler in root.handlers:
        handler.close()
    root.handlers, root.level = saved[0], saved[1]


@pytest.mark.usefixtures("restore_logging")
def test_run_host_uses_real_streams_and_keeps_stdout_clean(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    stdin = io.TextIOWrapper(frames({"type": "ping", "requestId": "p1"}))
    raw_stdout = io.BytesIO()
    stdout = io.TextIOWrapper(raw_stdout)
    monkeypatch.setattr(sys, "stdin", stdin)
    monkeypatch.setattr(sys, "stdout", stdout)
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setenv("PATH", "/usr/bin")
    monkeypatch.setenv("XDG_STATE_HOME", str(tmp_path / "state"))

    assert run_host(platform="darwin") == 0
    print("stray output")  # goes to stderr now, not into the message stream  # noqa: T201 - checking stray prints are harmless

    assert [m["type"] for m in decode(raw_stdout)] == ["pong"]
    assert "/opt/homebrew/bin" in __import__("os").environ["PATH"]
    assert (tmp_path / "Library" / "Logs" / "CrateDigger" / "helper.log").is_file()


@pytest.mark.usefixtures("restore_logging")
def test_logging_survives_an_unwritable_log_folder(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    blocker = tmp_path / "not-a-folder"
    blocker.write_text("")
    _configure_host_logging(blocker / "helper.log")
    assert "Can't write log file" in capsys.readouterr().err
