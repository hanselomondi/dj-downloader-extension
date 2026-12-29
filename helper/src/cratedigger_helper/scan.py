"""Find the songs already in a music folder, so the extension can flag duplicates."""

import json
import logging
import shutil
import subprocess
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from cratedigger_helper.errors import NotFoundError
from cratedigger_helper.filename import Track, parse_track_name

logger = logging.getLogger(__name__)

AUDIO_EXTENSIONS = frozenset(
    {".mp3", ".mp4", ".m4a", ".aac", ".flac", ".wav", ".aif", ".aiff", ".ogg", ".opus"}
)
FFPROBE_TIMEOUT_SEC = 15

Runner = Callable[..., subprocess.CompletedProcess[str]]


@dataclass(frozen=True)
class ScannedFile:
    """A song found on disk, and where its name came from."""

    path: Path
    track: Track
    source: Literal["tags", "filename"]


def scan(
    folder: Path,
    *,
    read_tags: bool = True,
    run: Runner = subprocess.run,
    which: Callable[[str], str | None] = shutil.which,
) -> list[ScannedFile]:
    """List audio files under ``folder`` (recursively, skipping hidden ones), sorted by path.

    Names come from the file's title and artist tags when both are present
    (read with ffprobe), otherwise from the ``Song (feat. X) - Artist`` file name.
    """
    if not folder.is_dir():
        msg = f"Folder doesn't exist: {folder}"
        raise NotFoundError(msg)
    ffprobe = which("ffprobe") if read_tags else None
    if read_tags and ffprobe is None:
        logger.warning("ffprobe not found; names will come from file names only")

    found: list[ScannedFile] = []
    base = folder.resolve()
    for path in sorted(base.rglob("*")):
        if not _is_audio(path, base):
            continue
        track = _track_from_tags(path, ffprobe, run) if ffprobe else None
        if track is not None:
            found.append(ScannedFile(path, track, "tags"))
        else:
            found.append(ScannedFile(path, parse_track_name(path.stem), "filename"))
    return found


def _is_audio(path: Path, base: Path) -> bool:
    if any(part.startswith(".") for part in path.relative_to(base).parts):
        return False
    return path.suffix.lower() in AUDIO_EXTENSIONS and path.is_file()


def _track_from_tags(path: Path, ffprobe: str, run: Runner) -> Track | None:
    command = [
        ffprobe,
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_entries",
        "format_tags=title,artist",
        str(path),  # absolute, so it can never be mistaken for an option
    ]
    try:
        completed = run(
            command, capture_output=True, text=True, check=False, timeout=FFPROBE_TIMEOUT_SEC
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        logger.warning("Couldn't read tags of %s: %s", path, exc)
        return None
    if completed.returncode != 0:
        return None
    try:
        data = json.loads(completed.stdout)
    except json.JSONDecodeError:
        return None
    tags = _tags(data)
    title, artist = tags.get("title", "").strip(), tags.get("artist", "").strip()
    if not title or not artist:
        return None
    return parse_track_name(f"{title} - {artist}")


def _tags(data: object) -> dict[str, str]:
    """Tags from ffprobe JSON, with lower-case keys (formats differ: TITLE vs title)."""
    if not isinstance(data, Mapping):
        return {}
    fmt = data.get("format")
    tags = fmt.get("tags") if isinstance(fmt, Mapping) else None
    if not isinstance(tags, Mapping):
        return {}
    return {str(k).lower(): v for k, v in tags.items() if isinstance(v, str)}
