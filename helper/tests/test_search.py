from typing import Any, Literal

import pytest

from cratedigger_helper.errors import InvalidRequestError, SearchFailedError
from cratedigger_helper.search import SearchResult, parse_result, search


def raw_song(video_id: str, title: str = "Calm Down", **extra: Any) -> dict[str, Any]:
    result: dict[str, Any] = {
        "videoId": video_id,
        "title": title,
        "artists": [{"name": "Rema", "id": "x"}, {"name": "Selena Gomez", "id": "y"}],
        "duration": "3:59",
        "duration_seconds": 239,
        "thumbnails": [
            {"url": "https://img/small", "width": 60, "height": 60},
            {"url": "https://img/large", "width": 544, "height": 544},
        ],
        "album": {"name": "Rave & Roses", "id": "z"},
    }
    result.update(extra)
    return result


class FakeClient:
    def __init__(self, songs: list[dict[str, Any]], videos: list[dict[str, Any]]) -> None:
        self.responses = {"songs": songs, "videos": videos}
        self.calls: list[tuple[str, str | None, int]] = []

    def search(
        self,
        query: str,
        filter: Literal["songs", "videos"] | None = None,  # noqa: A002
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        self.calls.append((query, filter, limit))
        assert filter is not None
        return self.responses[filter]


class FailingClient:
    def search(self, *_args: object, **_kwargs: object) -> list[dict[str, Any]]:
        msg = "HTTP 429"
        raise RuntimeError(msg)


def test_returns_songs_first_and_stops_at_limit() -> None:
    client = FakeClient(
        [raw_song("aaaaaaaaaaa"), raw_song("bbbbbbbbbbb")], [raw_song("ccccccccccc")]
    )
    results = search("calm down rema", limit=2, client=client)
    assert [r.video_id for r in results] == ["aaaaaaaaaaa", "bbbbbbbbbbb"]
    assert client.calls == [("calm down rema", "songs", 2)]  # no video search needed


def test_fills_up_with_videos_without_duplicates() -> None:
    client = FakeClient(
        [raw_song("aaaaaaaaaaa")],
        [raw_song("aaaaaaaaaaa"), raw_song("ccccccccccc", "Calm Down (Official Video)")],
    )
    results = search("  calm down  ", limit=5, client=client)
    assert [(r.video_id, r.kind) for r in results] == [
        ("aaaaaaaaaaa", "song"),
        ("ccccccccccc", "video"),
    ]
    assert client.calls[0][0] == "calm down"


def test_parses_fields() -> None:
    client = FakeClient([raw_song("aaaaaaaaaaa")], [])
    assert search("q", limit=1, client=client) == [
        SearchResult(
            video_id="aaaaaaaaaaa",
            title="Calm Down",
            artists=("Rema", "Selena Gomez"),
            duration_sec=239,
            thumbnail_url="https://img/large",
            album="Rave & Roses",
            kind="song",
        )
    ]


@pytest.mark.parametrize("query", ["", "   "])
def test_rejects_empty_query(query: str) -> None:
    with pytest.raises(InvalidRequestError, match="empty"):
        search(query, client=FakeClient([], []))


@pytest.mark.parametrize("limit", [0, 11])
def test_rejects_bad_limit(limit: int) -> None:
    with pytest.raises(InvalidRequestError, match="limit"):
        search("q", limit=limit, client=FakeClient([], []))


def test_wraps_client_errors() -> None:
    with pytest.raises(SearchFailedError, match="HTTP 429") as exc:
        search("q", client=FailingClient())
    assert exc.value.code == "search_failed"


class TestParseResult:
    @pytest.mark.parametrize(
        "raw",
        [
            {"title": "No id"},
            {"videoId": "short", "title": "Bad id"},
            {"videoId": 12345678901, "title": "Numeric id"},
            {"videoId": "aaaaaaaaaaa"},
            {"videoId": "aaaaaaaaaaa", "title": "   "},
        ],
    )
    def test_skips_unusable_results(self, raw: dict[str, Any]) -> None:
        assert parse_result(raw, "song") is None

    def test_minimal_result(self) -> None:
        result = parse_result({"videoId": "aaaaaaaaaaa", "title": " Song "}, "video")
        assert result == SearchResult("aaaaaaaaaaa", "Song", (), None, None, None, "video")

    @pytest.mark.parametrize(
        ("extra", "expected"),
        [
            ({"duration_seconds": None, "duration": "1:02:03"}, 3723),
            ({"duration_seconds": None, "duration": "45"}, 45),
            ({"duration_seconds": True, "duration": "2:00"}, 120),
            ({"duration_seconds": -1, "duration": None}, None),
            ({"duration_seconds": None, "duration": "soon"}, None),
        ],
    )
    def test_duration_fallbacks(self, extra: dict[str, Any], expected: int | None) -> None:
        result = parse_result(raw_song("aaaaaaaaaaa", **extra), "song")
        assert result is not None
        assert result.duration_sec == expected

    def test_tolerates_odd_shapes(self) -> None:
        raw = raw_song(
            "aaaaaaaaaaa",
            artists=[{"name": " A "}, {"name": ""}, {"id": "no-name"}, "not-a-dict"],
            thumbnails=[{"url": "https://img/nowidth"}, {"width": 999}, "junk"],
            album="not-a-dict",
        )
        result = parse_result(raw, "song")
        assert result is not None
        assert result.artists == ("A",)
        assert result.thumbnail_url == "https://img/nowidth"
        assert result.album is None

    def test_missing_lists(self) -> None:
        raw = raw_song("aaaaaaaaaaa", artists=None, thumbnails=[{"width": 10}])
        result = parse_result(raw, "song")
        assert result is not None
        assert result.artists == ()
        assert result.thumbnail_url is None

    def test_thumbnails_not_a_list(self) -> None:
        result = parse_result(raw_song("aaaaaaaaaaa", thumbnails="nope"), "song")
        assert result is not None
        assert result.thumbnail_url is None


def test_uses_real_client_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeClient([raw_song("aaaaaaaaaaa")], [])
    monkeypatch.setattr("cratedigger_helper.search._default_client", lambda: fake)
    assert [r.video_id for r in search("q", limit=1)] == ["aaaaaaaaaaa"]
