"""Canonical song names, and turning them into safe file names and paths.

The canonical form matches how DJs write their lists::

    Song (feat. Guest1, Guest2) - Artist1, Artist2
"""

import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

from cratedigger_helper.errors import PathOutsideOutputDirError

ARTIST_SEPARATOR = ", "
MAX_STEM_BYTES = 200
"""Leaves room for the extension and a folder path within common 255-byte name limits."""

_FEAT_PATTERN = re.compile(r"\s*\((?:feat\.?|ft\.?|featuring)\s+(?P<guests>[^)]+)\)", re.IGNORECASE)
_TITLE_ARTIST_SEPARATOR = " - "
# Characters Windows forbids in file names (and "/" for POSIX).
_FORBIDDEN = str.maketrans(dict.fromkeys('<>:"/\\|?*', "_"))
_WINDOWS_RESERVED = frozenset(
    ["CON", "PRN", "AUX", "NUL"]
    + [f"COM{i}" for i in range(1, 10)]
    + [f"LPT{i}" for i in range(1, 10)]
)


@dataclass(frozen=True)
class Track:
    """A song as the user names it."""

    title: str
    artists: tuple[str, ...]
    featuring: tuple[str, ...] = field(default=())

    @property
    def display_name(self) -> str:
        """``Song (feat. Guest) - Artist1, Artist2``, or ``Song - Artist`` without guests."""
        title = self.title
        if self.featuring:
            title = f"{title} (feat. {ARTIST_SEPARATOR.join(self.featuring)})"
        if not self.artists:
            return title
        return f"{title}{_TITLE_ARTIST_SEPARATOR}{ARTIST_SEPARATOR.join(self.artists)}"

    @property
    def tag_title(self) -> str:
        """The title tag: the song title including any ``(feat. …)`` part."""
        if not self.featuring:
            return self.title
        return f"{self.title} (feat. {ARTIST_SEPARATOR.join(self.featuring)})"


def split_names(value: str) -> tuple[str, ...]:
    """Split ``"A, B & C"``-style artist lists on commas, dropping blanks."""
    return tuple(part.strip() for part in value.split(",") if part.strip())


def parse_track_name(name: str) -> Track:
    """Parse ``Song (feat. X) - Artist1, Artist2`` back into a :class:`Track`.

    Titles may themselves contain `` - `` (e.g. ``Song - Radio Edit``), so the
    artists are taken from after the *last* separator. A name without a
    separator becomes a title with no artists.
    """
    name = name.strip()
    title, sep, artists = name.rpartition(_TITLE_ARTIST_SEPARATOR)
    if not sep:
        title, artists = name, ""
    featuring: tuple[str, ...] = ()
    match = _FEAT_PATTERN.search(title)
    if match:
        featuring = split_names(match.group("guests"))
        title = (title[: match.start()] + title[match.end() :]).strip()
    return Track(title=title.strip(), artists=split_names(artists), featuring=featuring)


def sanitize_stem(name: str) -> str:
    """Make ``name`` safe to use as a file name (without extension) on every OS."""
    name = unicodedata.normalize("NFC", name)
    name = re.sub(r"\s+", " ", name.translate(_FORBIDDEN))  # tabs/newlines become spaces
    name = "".join(ch for ch in name if unicodedata.category(ch) != "Cc").strip()
    name = name.rstrip(". ")  # Windows drops trailing dots and spaces
    name = _truncate_utf8(name, MAX_STEM_BYTES).rstrip(". ")
    if not name:
        return "untitled"
    if name.split(".")[0].upper() in _WINDOWS_RESERVED:
        name = f"{name}_"
    return name


def output_path(output_dir: Path, stem: str, extension: str) -> Path:
    """Return ``output_dir/stem.extension``, refusing anything that escapes the folder."""
    base = output_dir.resolve()
    candidate = (base / f"{stem}.{extension}").resolve()
    if candidate.parent != base:
        msg = f"{stem!r} would be written outside {base}"
        raise PathOutsideOutputDirError(msg)
    return candidate


def _truncate_utf8(text: str, max_bytes: int) -> str:
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text
    return encoded[:max_bytes].decode("utf-8", errors="ignore")
