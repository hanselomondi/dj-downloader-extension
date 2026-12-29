"""Smoke tests against the real YouTube Music.

Skipped in CI. Run with: uv run pytest -m network --no-cov
"""

import pytest

from cratedigger_helper.search import VIDEO_ID_PATTERN, search

pytestmark = pytest.mark.network


def test_real_search_finds_the_original_song() -> None:
    results = search("Rema Calm Down", limit=5)
    assert results, "YouTube Music returned nothing"
    assert all(VIDEO_ID_PATTERN.match(r.video_id) for r in results)
    assert any(r.title == "Calm Down" and "Rema" in r.artists for r in results)
