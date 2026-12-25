"""Download a song from YouTube, convert it, and tag it.

Behaviour proven against real YouTube in Phase 1's smoke test:

* ``FFmpegMetadata`` takes the title from yt-dlp's ``track`` field, so both
  ``track`` and ``title`` are overridden.
* The video description (``Provided to YouTube by …``) is dropped so it doesn't
  clutter DJ software; the source URL stays in the ``comment`` tag.
* Cover art is the video thumbnail cropped to a centred square.
"""

import logging
import shutil
import threading
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, Protocol

from yt_dlp import YoutubeDL
from yt_dlp.postprocessor.common import PostProcessor
from yt_dlp.utils import DownloadCancelled, DownloadError

from cratedigger_helper.errors import (
    CancelledError,
    DownloadFailedError,
    FfmpegMissingError,
    InvalidRequestError,
    NotFoundError,
)
from cratedigger_helper.filename import ARTIST_SEPARATOR, Track, output_path, sanitize_stem
from cratedigger_helper.search import VIDEO_ID_PATTERN

logger = logging.getLogger(__name__)

Format = Literal["mp3", "mp4"]
Stage = Literal["downloading", "converting", "tagging"]
ProgressCallback = Callable[[Stage, float], None]

BITRATES_KBPS = (128, 192, 256, 320)
# (post-processor, status) -> progress to report. "Tagging" spans two post-processors
# (tags, then cover art), so it starts with the first and ends with the second.
_PROGRESS_BY_POSTPROCESSOR: dict[tuple[str, str], tuple[Stage, float]] = {
    ("ExtractAudio", "started"): ("converting", 0.0),
    ("ExtractAudio", "finished"): ("converting", 100.0),
    ("Merger", "started"): ("converting", 0.0),
    ("Merger", "finished"): ("converting", 100.0),
    ("Metadata", "started"): ("tagging", 0.0),
    ("EmbedThumbnail", "finished"): ("tagging", 100.0),
}
_SQUARE_COVER = ["-c:v", "mjpeg", "-vf", "crop='min(iw,ih)':'min(iw,ih)'"]


@dataclass(frozen=True)
class DownloadRequest:
    """What to download and how to name and tag it."""

    video_id: str
    output_dir: Path
    track: Track
    format: Format = "mp3"
    bitrate_kbps: int = 320
    album: str | None = None


@dataclass(frozen=True)
class DownloadResult:
    """Where the file ended up; ``skipped`` if it already existed."""

    path: Path
    skipped: bool = False


class YoutubeDLLike(Protocol):
    """The part of ``yt_dlp.YoutubeDL`` we use (lets tests pass a fake)."""

    def add_post_processor(self, pp: Any, when: str = ...) -> None:  # noqa: ANN401 - yt-dlp is untyped
        """Register a post-processor."""

    def extract_info(self, url: str, download: bool = ...) -> dict[str, Any]:  # noqa: FBT001
        """Download ``url`` and return its info dict."""
        ...


YoutubeDLFactory = Callable[[dict[str, Any]], AbstractContextManager[YoutubeDLLike]]


class SetTagsPP(PostProcessor):  # type: ignore[misc] # yt-dlp is untyped
    """Replace yt-dlp's metadata with the user's names before tags are written.

    The class name must end in ``PP``: yt-dlp derives the display name by
    stripping the last two characters.
    """

    def __init__(self, track: Track, album: str | None) -> None:
        """Remember the tags to write."""
        super().__init__()
        self._track = track
        self._album = album

    def run(self, info: dict[str, Any]) -> tuple[list[str], dict[str, Any]]:
        """Overwrite the fields ``FFmpegMetadata`` reads."""
        info["title"] = info["track"] = self._track.tag_title
        info["artist"] = ARTIST_SEPARATOR.join(self._track.artists)
        info["artists"] = list(self._track.artists)
        info["description"] = None
        if self._album:
            info["album"] = self._album
        return [], info


def download(
    request: DownloadRequest,
    on_progress: ProgressCallback | None = None,
    *,
    ydl_factory: YoutubeDLFactory | None = None,
    which: Callable[[str], str | None] = shutil.which,
    cancel: threading.Event | None = None,
) -> DownloadResult:
    """Download, convert and tag one song. Returns the final file path.

    Setting ``cancel`` stops the download at the next progress update, removes the
    partial files this download created, and raises :class:`CancelledError`.
    """
    _validate(request)
    if which("ffmpeg") is None:
        msg = "ffmpeg isn't installed or isn't on PATH. See docs/installation.md."
        raise FfmpegMissingError(msg)

    stem = sanitize_stem(request.track.display_name)
    target = output_path(request.output_dir, stem, request.format)
    if target.exists():
        logger.info("%s already exists; skipping download", target)
        return DownloadResult(target, skipped=True)

    options = build_options(request, stem, on_progress, cancel)
    factory: YoutubeDLFactory = ydl_factory or YoutubeDL
    url = f"https://music.youtube.com/watch?v={request.video_id}"
    if cancel is not None and cancel.is_set():
        msg = "Download cancelled"
        raise CancelledError(msg)
    existing = _files_named(target.parent, stem)
    try:
        with factory(options) as ydl:
            ydl.add_post_processor(SetTagsPP(request.track, request.album), when="pre_process")
            info = ydl.extract_info(url, download=True)
    except DownloadCancelled as exc:
        _remove_new_files(target.parent, stem, existing)
        msg = "Download cancelled"
        raise CancelledError(msg) from exc
    except DownloadError as exc:
        raise DownloadFailedError(_clean_error(str(exc))) from exc

    return DownloadResult(_final_path(info, target))


def build_options(
    request: DownloadRequest,
    stem: str,
    on_progress: ProgressCallback | None,
    cancel: threading.Event | None = None,
) -> dict[str, Any]:
    """Build yt-dlp options for this request."""
    template = str(request.output_dir.resolve() / f"{stem.replace('%', '%%')}.%(ext)s")
    postprocessors: list[dict[str, Any]] = [
        {"key": "FFmpegThumbnailsConvertor", "format": "jpg", "when": "before_dl"},
    ]
    options: dict[str, Any] = {
        "outtmpl": template,
        "noplaylist": True,
        "quiet": True,
        "noprogress": True,
        "writethumbnail": True,
        "overwrites": False,
        "logger": _YtDlpLogger(),
        "postprocessor_args": {"thumbnailsconvertor+ffmpeg_o": _SQUARE_COVER},
    }
    if request.format == "mp3":
        options["format"] = "bestaudio/best"
        postprocessors.append(
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": str(request.bitrate_kbps),
            }
        )
    else:
        options["format"] = "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best"
        options["merge_output_format"] = "mp4"
    postprocessors += [{"key": "FFmpegMetadata", "add_metadata": True}, {"key": "EmbedThumbnail"}]
    options["postprocessors"] = postprocessors
    if on_progress is not None or cancel is not None:
        report = on_progress or _ignore_progress
        options["progress_hooks"] = [_cancellable(_download_hook(report), cancel)]
        options["postprocessor_hooks"] = [_cancellable(_postprocessor_hook(report), cancel)]
    return options


def _validate(request: DownloadRequest) -> None:
    if not VIDEO_ID_PATTERN.match(request.video_id):
        msg = f"Not a YouTube video ID: {request.video_id!r}"
        raise InvalidRequestError(msg)
    if request.bitrate_kbps not in BITRATES_KBPS:
        msg = f"bitrate must be one of {BITRATES_KBPS}, got {request.bitrate_kbps}"
        raise InvalidRequestError(msg)
    if not request.track.title.strip():
        msg = "A title is needed to name the file"
        raise InvalidRequestError(msg)
    if not request.output_dir.is_dir():
        msg = f"Output folder doesn't exist: {request.output_dir}"
        raise NotFoundError(msg)


def _download_hook(on_progress: ProgressCallback) -> Callable[[dict[str, Any]], None]:
    def hook(status: dict[str, Any]) -> None:
        if status.get("status") == "finished":
            on_progress("downloading", 100.0)
            return
        if status.get("status") != "downloading":
            return
        total = status.get("total_bytes") or status.get("total_bytes_estimate")
        done = status.get("downloaded_bytes") or 0
        if total:
            on_progress("downloading", min(100.0, done * 100.0 / total))

    return hook


def _postprocessor_hook(on_progress: ProgressCallback) -> Callable[[dict[str, Any]], None]:
    def hook(status: dict[str, Any]) -> None:
        key = (str(status.get("postprocessor")), str(status.get("status")))
        progress = _PROGRESS_BY_POSTPROCESSOR.get(key)
        if progress is not None:
            on_progress(*progress)

    return hook


def _ignore_progress(_stage: Stage, _percent: float) -> None:
    return None


def _cancellable(
    hook: Callable[[dict[str, Any]], None], cancel: threading.Event | None
) -> Callable[[dict[str, Any]], None]:
    """Wrap a yt-dlp hook so it stops the download once ``cancel`` is set."""

    def wrapped(status: dict[str, Any]) -> None:
        if cancel is not None and cancel.is_set():
            raise DownloadCancelled
        hook(status)

    return wrapped


def _files_named(folder: Path, stem: str) -> set[Path]:
    """Files whose name is ``stem.<anything>`` (yt-dlp's temporary and final files)."""
    prefix = f"{stem}."
    return {p for p in folder.iterdir() if p.name.startswith(prefix)}


def _remove_new_files(folder: Path, stem: str, existing: set[Path]) -> None:
    """Delete what this download created; never touch files that were already there."""
    for path in _files_named(folder, stem) - existing:
        try:
            path.unlink()
        except OSError as exc:
            logger.warning("Couldn't remove partial file %s: %s", path, exc)


def _final_path(info: dict[str, Any], expected: Path) -> Path:
    for item in _requested_downloads(info):
        filepath = item.get("filepath")
        if isinstance(filepath, str):
            return Path(filepath)
    return expected


def _requested_downloads(info: dict[str, Any]) -> Iterator[dict[str, Any]]:
    items = info.get("requested_downloads")
    if isinstance(items, list):
        yield from (item for item in items if isinstance(item, dict))


def _clean_error(message: str) -> str:
    message = message.removeprefix("ERROR: ").strip()
    return message or "Download failed for an unknown reason"


class _YtDlpLogger:
    """Route yt-dlp's output to logging: never print to stdout.

    Later, stdout carries Native Messaging frames, and stray text would corrupt them.
    """

    def debug(self, message: str) -> None:
        # yt-dlp sends ordinary info lines through debug() too, prefixed "[...]".
        logger.debug("%s", message)

    def info(self, message: str) -> None:
        logger.info("%s", message)

    def warning(self, message: str) -> None:
        logger.warning("%s", message)

    def error(self, message: str) -> None:
        logger.error("%s", message)
