"""The Native Messaging host: the loop Chrome talks to over stdin/stdout.

Requests are handled on worker threads so a long download never blocks a
``ping`` or ``cancel``. All writes go through one lock, so frames never interleave.
Message reference: docs/protocol.md.
"""

import logging
import os
import shutil
import sys
import threading
from collections.abc import Callable, Mapping
from concurrent.futures import ThreadPoolExecutor
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any, BinaryIO, Protocol

from yt_dlp.version import __version__ as yt_dlp_version

from cratedigger_helper import PROTOCOL_VERSION, __version__
from cratedigger_helper.download import (
    BITRATES_KBPS,
    DownloadRequest,
    DownloadResult,
    Stage,
    download,
)
from cratedigger_helper.errors import HelperError, InvalidRequestError
from cratedigger_helper.filename import Track
from cratedigger_helper.paths import augmented_path, log_file
from cratedigger_helper.protocol import ProtocolError, encode_message, read_message
from cratedigger_helper.scan import ScannedFile, scan
from cratedigger_helper.search import MAX_LIMIT, SearchResult, search

logger = logging.getLogger(__name__)

MAX_WORKERS = 4
SCAN_PAGE_SIZE = 500
"""Files per ``scanResults`` message, keeping each well under Chrome's 1 MiB limit."""
MAX_REQUEST_ID_LENGTH = 100

Message = dict[str, Any]


class DownloadFn(Protocol):
    """Signature of :func:`cratedigger_helper.download.download` used by the host."""

    def __call__(
        self,
        request: DownloadRequest,
        on_progress: Callable[[Stage, float], None] | None = None,
        *,
        cancel: threading.Event | None = None,
    ) -> DownloadResult:
        """Download one song."""
        ...


class Host:
    """Reads requests, dispatches them, and writes replies and events."""

    def __init__(  # noqa: PLR0913 - every collaborator is injectable for tests
        self,
        stdin: BinaryIO,
        stdout: BinaryIO,
        *,
        search_fn: Callable[..., list[SearchResult]] = search,
        download_fn: DownloadFn = download,
        scan_fn: Callable[..., list[ScannedFile]] = scan,
        which: Callable[[str], str | None] = shutil.which,
        max_workers: int = MAX_WORKERS,
    ) -> None:
        """Wire up the streams and the operations requests map to."""
        self._stdin = stdin
        self._stdout = stdout
        self._search = search_fn
        self._download = download_fn
        self._scan = scan_fn
        self._which = which
        self._write_lock = threading.Lock()
        self._jobs_lock = threading.Lock()
        self._jobs: dict[str, threading.Event] = {}
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="request")

    def serve(self) -> int:
        """Handle requests until Chrome closes the pipe. Returns a process exit code."""
        try:
            while True:
                try:
                    message = read_message(self._stdin)
                except ProtocolError as exc:
                    # The stream can't be trusted to be in sync any more: report and stop.
                    logger.error("Protocol error: %s", exc)  # noqa: TRY400 - expected condition
                    self.send(
                        {
                            "type": "error",
                            "requestId": None,
                            "code": "invalid_request",
                            "message": str(exc),
                        }
                    )
                    return 1
                if message is None:
                    return 0
                self.handle(message)
        finally:
            self._shutdown()

    def handle(self, message: Mapping[str, Any]) -> None:
        """Validate one request and run it (inline for quick ones, on a worker otherwise)."""
        request_id = message.get("requestId")
        if not isinstance(request_id, str) or not 0 < len(request_id) <= MAX_REQUEST_ID_LENGTH:
            self._error(None, InvalidRequestError("requestId must be a non-empty string"))
            return
        kind = message.get("type")
        if kind == "ping":
            self.send(self._pong(request_id))
        elif kind == "cancel":
            self._run(request_id, lambda: self._cancel(request_id, message))
        elif kind == "search":
            self._executor.submit(
                self._run, request_id, lambda: self._do_search(request_id, message)
            )
        elif kind == "download":
            self._start_download(request_id, message)
        elif kind == "scan":
            self._executor.submit(self._run, request_id, lambda: self._do_scan(request_id, message))
        else:
            self._error(request_id, InvalidRequestError(f"Unknown request type: {kind!r}"))

    def send(self, message: Message) -> None:
        """Write one framed message to Chrome."""
        frame = encode_message(message)
        with self._write_lock:
            self._stdout.write(frame)
            self._stdout.flush()

    # ------------------------------------------------------------------ requests

    def _pong(self, request_id: str) -> Message:
        return {
            "type": "pong",
            "requestId": request_id,
            "helperVersion": __version__,
            "protocolVersion": PROTOCOL_VERSION,
            "ytDlpVersion": yt_dlp_version,
            "ffmpegAvailable": self._which("ffmpeg") is not None,
        }

    def _do_search(self, request_id: str, message: Mapping[str, Any]) -> None:
        query = _required_str(message, "query")
        limit = _optional_int(message, "limit", 5)
        if not 1 <= limit <= MAX_LIMIT:
            msg = f"limit must be between 1 and {MAX_LIMIT}"
            raise InvalidRequestError(msg)
        results = self._search(query, limit=limit)
        self.send(
            {
                "type": "searchResults",
                "requestId": request_id,
                "results": [_result_json(r) for r in results],
            }
        )

    def _start_download(self, request_id: str, message: Mapping[str, Any]) -> None:
        try:
            request = _download_request(message)
        except HelperError as exc:
            self._error(request_id, exc, job_id=request_id)
            return
        cancel = threading.Event()
        with self._jobs_lock:
            if request_id in self._jobs:
                self._error(request_id, InvalidRequestError(f"Job {request_id} is already running"))
                return
            self._jobs[request_id] = cancel
        self._executor.submit(self._run_download, request_id, request, cancel)

    def _run_download(self, job_id: str, request: DownloadRequest, cancel: threading.Event) -> None:
        last: dict[Stage, int] = {}

        def progress(stage: Stage, percent: float) -> None:
            whole = int(percent)
            if last.get(stage) == whole:
                return  # yt-dlp reports many times per percent; don't flood Chrome
            last[stage] = whole
            self.send({"type": "progress", "jobId": job_id, "stage": stage, "percent": whole})

        try:
            result = self._download(request, progress, cancel=cancel)
        except HelperError as exc:
            self._error(job_id, exc, job_id=job_id)
        except Exception as exc:
            logger.exception("Download %s failed unexpectedly", job_id)
            self._internal_error(job_id, exc, job_id=job_id)
        else:
            self.send(
                {
                    "type": "done",
                    "requestId": job_id,
                    "jobId": job_id,
                    "path": str(result.path),
                    "skipped": result.skipped,
                }
            )
        finally:
            with self._jobs_lock:
                self._jobs.pop(job_id, None)

    def _cancel(self, request_id: str, message: Mapping[str, Any]) -> None:
        job_id = _required_str(message, "jobId")
        with self._jobs_lock:
            event = self._jobs.get(job_id)
        if event is not None:
            event.set()
        # The download itself then ends with an `error` event, code "cancelled".
        self.send(
            {
                "type": "cancelRequested",
                "requestId": request_id,
                "jobId": job_id,
                "found": event is not None,
            }
        )

    def _do_scan(self, request_id: str, message: Mapping[str, Any]) -> None:
        folder = _absolute_path(message, "outputDir")
        read_tags = message.get("readTags", True)
        if not isinstance(read_tags, bool):
            msg = "readTags must be true or false"
            raise InvalidRequestError(msg)
        files = self._scan(folder, read_tags=read_tags)
        pages = [files[i : i + SCAN_PAGE_SIZE] for i in range(0, len(files), SCAN_PAGE_SIZE)] or [
            []
        ]
        for number, page in enumerate(pages, start=1):
            self.send(
                {
                    "type": "scanResults",
                    "requestId": request_id,
                    "files": [_scanned_json(f) for f in page],
                    "done": number == len(pages),
                }
            )

    # ------------------------------------------------------------------ plumbing

    def _run(self, request_id: str, work: Callable[[], None]) -> None:
        """Run ``work``, turning any failure into an ``error`` message for ``request_id``."""
        try:
            work()
        except HelperError as exc:
            self._error(request_id, exc)
        except Exception as exc:
            logger.exception("Request %s failed unexpectedly", request_id)
            self._internal_error(request_id, exc)

    def _error(
        self, request_id: str | None, exc: HelperError, *, job_id: str | None = None
    ) -> None:
        message: Message = {
            "type": "error",
            "requestId": request_id,
            "code": exc.code,
            "message": exc.message,
        }
        if job_id is not None:
            message["jobId"] = job_id
        self.send(message)

    def _internal_error(
        self, request_id: str, exc: Exception, *, job_id: str | None = None
    ) -> None:
        self._error(request_id, HelperError(f"Unexpected error: {exc}"), job_id=job_id)

    def _shutdown(self) -> None:
        with self._jobs_lock:
            for event in self._jobs.values():
                event.set()
        self._executor.shutdown(wait=True, cancel_futures=True)


def run_host(platform: str = sys.platform) -> int:
    """Entry point when Chrome starts the helper. Never lets anything else write to stdout."""
    stdin, stdout = sys.stdin.buffer, sys.stdout.buffer
    sys.stdout = sys.stderr  # a stray print() would corrupt the message stream
    os.environ["PATH"] = augmented_path(os.environ.get("PATH", ""), platform)
    _configure_host_logging(log_file(platform, os.environ, Path.home()))
    logger.info("Helper %s started by %s", __version__, " ".join(sys.argv[1:]) or "a terminal")
    return Host(stdin, stdout).serve()


def _configure_host_logging(path: Path) -> None:
    handlers: list[logging.Handler] = [logging.StreamHandler(sys.stderr)]
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        handlers.append(
            RotatingFileHandler(path, maxBytes=1_000_000, backupCount=2, encoding="utf-8")
        )
    except OSError as exc:
        sys.stderr.write(f"Can't write log file {path}: {exc}\n")
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(threadName)s %(name)s: %(message)s",
        handlers=handlers,
        force=True,
    )


# ---------------------------------------------------------------------- parsing


def _download_request(message: Mapping[str, Any]) -> DownloadRequest:
    fmt = message.get("format", "mp3")
    if fmt not in ("mp3", "mp4"):
        msg = "format must be mp3 or mp4"
        raise InvalidRequestError(msg)
    bitrate = _optional_int(message, "bitrateKbps", 320)
    if bitrate not in BITRATES_KBPS:
        msg = f"bitrateKbps must be one of {BITRATES_KBPS}"
        raise InvalidRequestError(msg)
    album = message.get("album")
    if album is not None and not isinstance(album, str):
        msg = "album must be a string"
        raise InvalidRequestError(msg)
    track = Track(
        title=_required_str(message, "title"),
        artists=_str_list(message, "artists", required=True),
        featuring=_str_list(message, "featuring", required=False),
    )
    return DownloadRequest(
        video_id=_required_str(message, "videoId"),
        output_dir=_absolute_path(message, "outputDir"),
        track=track,
        format=fmt,
        bitrate_kbps=bitrate,
        album=album or None,
    )


def _required_str(message: Mapping[str, Any], key: str) -> str:
    value = message.get(key)
    if not isinstance(value, str) or not value.strip():
        msg = f"{key} must be a non-empty string"
        raise InvalidRequestError(msg)
    return value.strip()


def _optional_int(message: Mapping[str, Any], key: str, default: int) -> int:
    value = message.get(key, default)
    if not isinstance(value, int) or isinstance(value, bool):
        msg = f"{key} must be an integer"
        raise InvalidRequestError(msg)
    return value


def _str_list(message: Mapping[str, Any], key: str, *, required: bool) -> tuple[str, ...]:
    value = message.get(key, [])
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        msg = f"{key} must be a list of strings"
        raise InvalidRequestError(msg)
    names = tuple(v.strip() for v in value if v.strip())
    if required and not names:
        msg = f"{key} must name at least one artist"
        raise InvalidRequestError(msg)
    return names


def _absolute_path(message: Mapping[str, Any], key: str) -> Path:
    path = Path(_required_str(message, key)).expanduser()
    if not path.is_absolute():
        msg = f"{key} must be an absolute path"
        raise InvalidRequestError(msg)
    return path


def _result_json(result: SearchResult) -> Message:
    return {
        "videoId": result.video_id,
        "title": result.title,
        "artists": list(result.artists),
        "durationSec": result.duration_sec,
        "thumbnailUrl": result.thumbnail_url,
        "album": result.album,
        "kind": result.kind,
    }


def _scanned_json(file: ScannedFile) -> Message:
    return {
        "path": str(file.path),
        "title": file.track.title,
        "artists": list(file.track.artists),
        "featuring": list(file.track.featuring),
        "source": file.source,
    }
