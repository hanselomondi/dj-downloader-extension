"""Search YouTube Music for a song."""

import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, Literal, Protocol

from cratedigger_helper.errors import InvalidRequestError, SearchFailedError

MAX_LIMIT = 10
VIDEO_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{11}$")

Kind = Literal["song", "video"]
_FILTERS: tuple[tuple[Kind, Literal["songs", "videos"]], ...] = (
    ("song", "songs"),  # official audio first: what DJs want
    ("video", "videos"),  # then music videos, to fill up the list
)


class SearchClient(Protocol):
    """The part of ``ytmusicapi.YTMusic`` we use (lets tests pass a fake)."""

    def search(
        self,
        query: str,
        filter: Literal["songs", "videos"] | None = None,  # noqa: A002 - ytmusicapi's name
        *,
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        """Return raw search results."""
        ...


@dataclass(frozen=True)
class SearchResult:
    """One candidate match on YouTube Music."""

    video_id: str
    title: str
    artists: tuple[str, ...]
    duration_sec: int | None
    thumbnail_url: str | None
    album: str | None
    kind: Kind


def search(query: str, limit: int = 5, client: SearchClient | None = None) -> list[SearchResult]:
    """Return up to ``limit`` matches: songs first, then videos, without duplicates."""
    query = query.strip()
    if not query:
        msg = "Search query is empty"
        raise InvalidRequestError(msg)
    if not 1 <= limit <= MAX_LIMIT:
        msg = f"limit must be between 1 and {MAX_LIMIT}, got {limit}"
        raise InvalidRequestError(msg)
    if client is None:
        client = _default_client()

    results: list[SearchResult] = []
    seen: set[str] = set()
    for kind, search_filter in _FILTERS:
        try:
            raw_results = client.search(query, filter=search_filter, limit=limit)
        except Exception as exc:  # ytmusicapi raises bare Exceptions and requests errors
            msg = f"YouTube Music search failed: {exc}"
            raise SearchFailedError(msg) from exc
        for raw in raw_results:
            result = parse_result(raw, kind)
            if result is None or result.video_id in seen:
                continue
            seen.add(result.video_id)
            results.append(result)
            if len(results) == limit:
                return results
    return results


def parse_result(raw: Mapping[str, Any], kind: Kind) -> SearchResult | None:
    """Turn one raw ytmusicapi result into a :class:`SearchResult`; ``None`` if unusable."""
    video_id = raw.get("videoId")
    title = raw.get("title")
    if not isinstance(video_id, str) or not VIDEO_ID_PATTERN.match(video_id):
        return None
    if not isinstance(title, str) or not title.strip():
        return None
    return SearchResult(
        video_id=video_id,
        title=title.strip(),
        artists=_artists(raw.get("artists")),
        duration_sec=_duration(raw),
        thumbnail_url=_largest_thumbnail(raw.get("thumbnails")),
        album=_album(raw.get("album")),
        kind=kind,
    )


def _default_client() -> SearchClient:  # pragma: no cover - real network client
    from ytmusicapi import YTMusic  # noqa: PLC0415 - slow import, only when needed

    return YTMusic()


def _artists(value: object) -> tuple[str, ...]:
    if not isinstance(value, list):
        return ()
    names = (a.get("name") for a in value if isinstance(a, dict))
    return tuple(n.strip() for n in names if isinstance(n, str) and n.strip())


def _duration(raw: Mapping[str, Any]) -> int | None:
    seconds = raw.get("duration_seconds")
    if isinstance(seconds, int) and not isinstance(seconds, bool) and seconds >= 0:
        return seconds
    text = raw.get("duration")
    if not isinstance(text, str) or not re.fullmatch(r"\d+(:\d{1,2}){0,2}", text):
        return None
    total = 0
    for part in text.split(":"):
        total = total * 60 + int(part)
    return total


def _largest_thumbnail(value: object) -> str | None:
    if not isinstance(value, list):
        return None
    candidates = [t for t in value if isinstance(t, dict) and isinstance(t.get("url"), str)]
    if not candidates:
        return None
    best = max(candidates, key=_width)
    url: str = best["url"]
    return url


def _width(thumbnail: dict[str, Any]) -> int:
    width = thumbnail.get("width")
    return width if isinstance(width, int) else 0


def _album(value: object) -> str | None:
    if isinstance(value, dict) and isinstance(value.get("name"), str):
        name: str = value["name"]
        return name
    return None
