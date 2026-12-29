"""Errors the helper reports. Each carries a stable ``code`` (see docs/protocol.md)."""


class HelperError(Exception):
    """Base class: an error the extension or CLI user should see."""

    code = "internal"

    def __init__(self, message: str) -> None:
        """Store a human-readable message."""
        super().__init__(message)
        self.message = message


class InvalidRequestError(HelperError):
    """The request itself is malformed (bad video ID, empty query, …)."""

    code = "invalid_request"


class NotFoundError(HelperError):
    """A file or folder the request names doesn't exist."""

    code = "not_found"


class SearchFailedError(HelperError):
    """YouTube Music couldn't be searched (offline, blocked, changed API)."""

    code = "search_failed"


class DownloadFailedError(HelperError):
    """yt-dlp couldn't download or convert the song."""

    code = "download_failed"


class CancelledError(HelperError):
    """The user cancelled the download."""

    code = "cancelled"


class FfmpegMissingError(HelperError):
    """ffmpeg isn't installed or isn't on PATH."""

    code = "ffmpeg_missing"


class PathOutsideOutputDirError(HelperError):
    """A file name would place the file outside the chosen output folder."""

    code = "path_outside_output_dir"
