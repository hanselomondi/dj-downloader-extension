import logging
import threading
from collections.abc import Callable
from pathlib import Path
from types import TracebackType
from typing import Any, Self

import pytest
from yt_dlp.utils import DownloadCancelled, DownloadError

from cratedigger_helper.download import (
    DownloadRequest,
    DownloadResult,
    SetTagsPP,
    Stage,
    _YtDlpLogger,
    build_options,
    download,
)
from cratedigger_helper.errors import (
    CancelledError,
    DownloadFailedError,
    FfmpegMissingError,
    InvalidRequestError,
    NotFoundError,
)
from cratedigger_helper.filename import Track

TRACK = Track("Calm Down", ("Rema", "Selena Gomez"), ("Selena Gomez",))
VIDEO_ID = "P10w_ESJupM"
STEM = "Calm Down (feat. Selena Gomez) - Rema, Selena Gomez"


def has_ffmpeg(_name: str) -> str | None:
    return "/usr/bin/ffmpeg"


def no_ffmpeg(_name: str) -> str | None:
    return None


class FakeYDL:
    """Stands in for yt_dlp.YoutubeDL: replays hooks and reports a file path."""

    instances: list["FakeYDL"] = []  # noqa: RUF012 - test bookkeeping

    def __init__(
        self,
        options: dict[str, Any],
        *,
        events: list[tuple[str, dict[str, Any]]] | None = None,
        info: dict[str, Any] | None = None,
        error: Exception | None = None,
        creates: list[str] | None = None,
    ) -> None:
        self.options = options
        self.events = events or []
        self.info = info if info is not None else {}
        self.error = error
        self.creates = creates or []
        self.postprocessors: list[tuple[Any, str]] = []
        self.urls: list[str] = []
        FakeYDL.instances.append(self)

    def __enter__(self) -> Self:
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        return None

    def add_post_processor(self, pp: Any, when: str = "post_process") -> None:
        self.postprocessors.append((pp, when))

    def extract_info(self, url: str, download: bool = True) -> dict[str, Any]:  # noqa: FBT001, FBT002
        assert download
        self.urls.append(url)
        folder = Path(self.options["outtmpl"]).parent
        for name in self.creates:  # yt-dlp's temporary files
            (folder / name).write_bytes(b"partial")
        if self.error:
            raise self.error
        for kind, status in self.events:
            for hook in self.options.get(f"{kind}_hooks", []):
                hook(status)
        return self.info


def factory(**kwargs: Any) -> Callable[[dict[str, Any]], FakeYDL]:
    FakeYDL.instances.clear()
    return lambda options: FakeYDL(options, **kwargs)


def request(tmp_path: Path, **overrides: Any) -> DownloadRequest:
    values: dict[str, Any] = {"video_id": VIDEO_ID, "output_dir": tmp_path, "track": TRACK}
    values.update(overrides)
    return DownloadRequest(**values)


class TestDownload:
    def test_downloads_and_reports_yt_dlp_path(self, tmp_path: Path) -> None:
        final = tmp_path / f"{STEM}.mp3"
        info = {"requested_downloads": ["junk", {"filepath": str(final)}]}
        result = download(request(tmp_path), ydl_factory=factory(info=info), which=has_ffmpeg)
        assert result == DownloadResult(final)
        ydl = FakeYDL.instances[0]
        assert ydl.urls == [f"https://music.youtube.com/watch?v={VIDEO_ID}"]
        [(pp, when)] = ydl.postprocessors
        assert isinstance(pp, SetTagsPP)
        assert when == "pre_process"

    @pytest.mark.parametrize(
        "info", [{}, {"requested_downloads": "nope"}, {"requested_downloads": [{}]}]
    )
    def test_falls_back_to_expected_path(self, tmp_path: Path, info: dict[str, Any]) -> None:
        result = download(request(tmp_path), ydl_factory=factory(info=info), which=has_ffmpeg)
        assert result == DownloadResult(tmp_path.resolve() / f"{STEM}.mp3")

    def test_skips_existing_file(self, tmp_path: Path) -> None:
        existing = tmp_path / f"{STEM}.mp4"
        existing.write_bytes(b"already here")
        result = download(request(tmp_path, format="mp4"), ydl_factory=factory(), which=has_ffmpeg)
        assert result == DownloadResult(existing.resolve(), skipped=True)
        assert FakeYDL.instances == []

    def test_reports_progress_by_stage(self, tmp_path: Path) -> None:
        events: list[tuple[str, dict[str, Any]]] = [
            ("progress", {"status": "downloading", "downloaded_bytes": 0, "total_bytes": None}),
            ("progress", {"status": "downloading", "downloaded_bytes": 50, "total_bytes": 200}),
            (
                "progress",
                {"status": "downloading", "downloaded_bytes": 150, "total_bytes_estimate": 100},
            ),
            ("progress", {"status": "downloading", "total_bytes": 100}),
            ("progress", {"status": "error"}),
            ("progress", {"status": "finished"}),
            ("postprocessor", {"status": "started", "postprocessor": "ThumbnailsConvertor"}),
            ("postprocessor", {"status": "started", "postprocessor": "ExtractAudio"}),
            ("postprocessor", {"status": "processing", "postprocessor": "ExtractAudio"}),
            ("postprocessor", {"status": "finished", "postprocessor": "ExtractAudio"}),
            ("postprocessor", {"status": "started", "postprocessor": "Metadata"}),
            ("postprocessor", {"status": "finished", "postprocessor": "Metadata"}),
            ("postprocessor", {"status": "started", "postprocessor": "EmbedThumbnail"}),
            ("postprocessor", {"status": "finished", "postprocessor": "EmbedThumbnail"}),
            ("postprocessor", {"status": "started"}),
        ]
        seen: list[tuple[Stage, float]] = []
        download(
            request(tmp_path),
            lambda stage, pct: seen.append((stage, pct)),
            ydl_factory=factory(events=events),
            which=has_ffmpeg,
        )
        assert seen == [
            ("downloading", 25.0),
            ("downloading", 100.0),
            ("downloading", 0.0),
            ("downloading", 100.0),
            ("converting", 0.0),
            ("converting", 100.0),
            ("tagging", 0.0),
            ("tagging", 100.0),
        ]

    @pytest.mark.parametrize(
        ("message", "expected"),
        [
            ("ERROR: [youtube] x: Video unavailable", "[youtube] x: Video unavailable"),
            ("ERROR: ", "unknown reason"),
        ],
    )
    def test_wraps_yt_dlp_errors(self, tmp_path: Path, message: str, expected: str) -> None:
        with pytest.raises(DownloadFailedError, match=expected.replace("[", r"\[")) as exc:
            download(
                request(tmp_path),
                ydl_factory=factory(error=DownloadError(message)),
                which=has_ffmpeg,
            )
        assert exc.value.code == "download_failed"

    def test_requires_ffmpeg(self, tmp_path: Path) -> None:
        with pytest.raises(FfmpegMissingError):
            download(request(tmp_path), ydl_factory=factory(), which=no_ffmpeg)

    @pytest.mark.parametrize(
        ("overrides", "match"),
        [
            ({"video_id": "https://evil.example/x"}, "video ID"),
            ({"video_id": "P10w_ESJup"}, "video ID"),
            ({"bitrate_kbps": 999}, "bitrate"),
            ({"track": Track("  ", ("A",))}, "title"),
        ],
    )
    def test_rejects_invalid_requests(
        self, tmp_path: Path, overrides: dict[str, Any], match: str
    ) -> None:
        with pytest.raises(InvalidRequestError, match=match):
            download(request(tmp_path, **overrides), ydl_factory=factory(), which=has_ffmpeg)

    def test_rejects_missing_folder(self, tmp_path: Path) -> None:
        with pytest.raises(NotFoundError):
            download(request(tmp_path / "missing"), ydl_factory=factory(), which=has_ffmpeg)


class TestBuildOptions:
    def test_mp3(self, tmp_path: Path) -> None:
        options = build_options(request(tmp_path, bitrate_kbps=192), "100% Song - A", None)
        assert options["outtmpl"] == str(tmp_path.resolve() / "100%% Song - A.%(ext)s")
        assert options["format"] == "bestaudio/best"
        keys = [pp["key"] for pp in options["postprocessors"]]
        assert keys == [
            "FFmpegThumbnailsConvertor",
            "FFmpegExtractAudio",
            "FFmpegMetadata",
            "EmbedThumbnail",
        ]
        assert options["postprocessors"][1]["preferredquality"] == "192"
        assert "progress_hooks" not in options
        assert options["quiet"]
        assert options["noplaylist"]

    def test_mp4(self, tmp_path: Path) -> None:
        options = build_options(request(tmp_path, format="mp4"), "Song", lambda _s, _p: None)
        assert options["merge_output_format"] == "mp4"
        keys = [pp["key"] for pp in options["postprocessors"]]
        assert keys == ["FFmpegThumbnailsConvertor", "FFmpegMetadata", "EmbedThumbnail"]
        assert len(options["progress_hooks"]) == len(options["postprocessor_hooks"]) == 1


class TestSetTagsPP:
    def test_overwrites_metadata(self) -> None:
        info: dict[str, Any] = {
            "title": "Calm Down",
            "track": "Calm Down",
            "description": "Provided to YouTube",
        }
        files, out = SetTagsPP(TRACK, "Rave & Roses").run(info)
        assert files == []
        assert out["title"] == out["track"] == "Calm Down (feat. Selena Gomez)"
        assert out["artist"] == "Rema, Selena Gomez"
        assert out["artists"] == ["Rema", "Selena Gomez"]
        assert out["description"] is None
        assert out["album"] == "Rave & Roses"

    def test_keeps_youtube_album_when_none_given(self) -> None:
        _, out = SetTagsPP(TRACK, None).run({"album": "From YouTube"})
        assert out["album"] == "From YouTube"


def test_yt_dlp_logger_routes_to_logging(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG, logger="cratedigger_helper.download")
    log = _YtDlpLogger()
    log.debug("d")
    log.info("i")
    log.warning("w")
    log.error("e")
    assert [r.levelname for r in caplog.records] == ["DEBUG", "INFO", "WARNING", "ERROR"]


class TestCancel:
    def test_cancelled_before_start(self, tmp_path: Path) -> None:
        cancel = threading.Event()
        cancel.set()
        with pytest.raises(CancelledError) as exc:
            download(request(tmp_path), ydl_factory=factory(), which=has_ffmpeg, cancel=cancel)
        assert exc.value.code == "cancelled"
        assert FakeYDL.instances == []

    def test_cancel_mid_download_removes_only_new_files(self, tmp_path: Path) -> None:
        keep = tmp_path / f"{STEM}.flac"  # the user's own file with the same name
        keep.write_bytes(b"mine")
        unrelated = tmp_path / "Other - Song.webm.part"
        unrelated.write_bytes(b"other job")
        cancel = threading.Event()
        events: list[tuple[str, dict[str, Any]]] = [
            ("progress", {"status": "downloading", "downloaded_bytes": 10, "total_bytes": 100}),
            ("progress", {"status": "downloading", "downloaded_bytes": 20, "total_bytes": 100}),
        ]
        seen: list[float] = []

        def on_progress(_stage: Stage, pct: float) -> None:
            seen.append(pct)
            cancel.set()  # the user clicks cancel after the first update

        with pytest.raises(CancelledError):
            download(
                request(tmp_path),
                on_progress,
                ydl_factory=factory(events=events, creates=[f"{STEM}.webm.part", f"{STEM}.jpg"]),
                which=has_ffmpeg,
                cancel=cancel,
            )
        assert seen == [10.0]
        assert sorted(p.name for p in tmp_path.iterdir()) == sorted([keep.name, unrelated.name])

    def test_cancel_without_progress_callback(self, tmp_path: Path) -> None:
        cancel = threading.Event()
        cancel.set()
        options = build_options(request(tmp_path), STEM, None, cancel)
        with pytest.raises(DownloadCancelled):
            options["postprocessor_hooks"][0]({"status": "started", "postprocessor": "Metadata"})
        cancel.clear()
        options["progress_hooks"][0]({"status": "finished"})  # reported to nobody, no error

    def test_partial_file_that_cannot_be_removed_is_logged(
        self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
    ) -> None:
        def refuse(*_args: object, **_kwargs: object) -> None:
            msg = "locked"
            raise PermissionError(msg)

        monkeypatch.setattr(Path, "unlink", refuse)
        events: list[tuple[str, dict[str, Any]]] = [("progress", {"status": "downloading"})]
        fake_factory = factory(events=events, creates=[f"{STEM}.webm.part"])
        cancel = threading.Event()  # set once yt-dlp has started, so a partial file exists

        def start_then_cancel(options: dict[str, Any]) -> FakeYDL:
            cancel.set()
            return fake_factory(options)

        with pytest.raises(CancelledError):
            download(
                request(tmp_path), ydl_factory=start_then_cancel, which=has_ffmpeg, cancel=cancel
            )
        assert "Couldn't remove partial file" in caplog.text
