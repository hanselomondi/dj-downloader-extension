from pathlib import Path

import pytest

from cratedigger_helper.errors import PathOutsideOutputDirError
from cratedigger_helper.filename import (
    MAX_STEM_BYTES,
    Track,
    output_path,
    parse_track_name,
    sanitize_stem,
    split_names,
)


class TestTrack:
    def test_display_name_with_guests(self) -> None:
        track = Track("Calm Down", ("Rema",), ("Selena Gomez",))
        assert track.display_name == "Calm Down (feat. Selena Gomez) - Rema"
        assert track.tag_title == "Calm Down (feat. Selena Gomez)"

    def test_display_name_with_several_artists_and_guests(self) -> None:
        track = Track("Song", ("A", "B"), ("C", "D"))
        assert track.display_name == "Song (feat. C, D) - A, B"

    def test_display_name_without_guests(self) -> None:
        track = Track("Water", ("Tyla",))
        assert track.display_name == "Water - Tyla"
        assert track.tag_title == "Water"

    def test_display_name_without_artists(self) -> None:
        assert Track("Untitled jam", ()).display_name == "Untitled jam"


class TestSplitNames:
    def test_splits_and_trims(self) -> None:
        assert split_names(" Rema ,Selena Gomez,, ") == ("Rema", "Selena Gomez")

    def test_empty(self) -> None:
        assert split_names("") == ()


class TestParseTrackName:
    @pytest.mark.parametrize(
        ("name", "expected"),
        [
            (
                "Calm Down (feat. Selena Gomez) - Rema",
                Track("Calm Down", ("Rema",), ("Selena Gomez",)),
            ),
            ("Song (ft. A, B) - X, Y", Track("Song", ("X", "Y"), ("A", "B"))),
            ("Song (Featuring A) - X", Track("Song", ("X",), ("A",))),
            ("Song (feat A) - X", Track("Song", ("X",), ("A",))),
            ("Water - Tyla", Track("Water", ("Tyla",))),
            ("Song - Radio Edit - Artist", Track("Song - Radio Edit", ("Artist",))),
            ("Song (Remix) - Artist", Track("Song (Remix)", ("Artist",))),
            ("Song (feat. A) (Remix) - Artist", Track("Song (Remix)", ("Artist",), ("A",))),
            ("Just a title", Track("Just a title", ())),
            ("  padded - name  ", Track("padded", ("name",))),
        ],
    )
    def test_parses(self, name: str, expected: Track) -> None:
        assert parse_track_name(name) == expected

    def test_round_trip(self) -> None:
        track = Track("Unavailable", ("Davido",), ("Musa Keys",))
        assert parse_track_name(track.display_name) == track


class TestSanitizeStem:
    @pytest.mark.parametrize(
        ("raw", "expected"),
        [
            ("Calm Down (feat. Selena Gomez) - Rema", "Calm Down (feat. Selena Gomez) - Rema"),
            ('AC/DC: "Back" <In> | Black? *', "AC_DC_ _Back_ _In_ _ Black_ _"),
            ("tab\tand\nnewline", "tab and newline"),
            ("bell\x07char", "bellchar"),
            ("trailing dots...", "trailing dots"),
            ("   ", "untitled"),
            ("...", "untitled"),
            ("CON", "CON_"),
            ("com1.backup", "com1.backup_"),
            ("Console", "Console"),
            ("Beyonce\u0301", "Beyoncé"),
        ],
    )
    def test_sanitizes(self, raw: str, expected: str) -> None:
        assert sanitize_stem(raw) == expected

    def test_truncates_long_names_without_splitting_characters(self) -> None:
        stem = sanitize_stem("é" * 300)
        assert len(stem.encode("utf-8")) <= MAX_STEM_BYTES
        assert set(stem) == {"é"}


class TestOutputPath:
    def test_inside_folder(self, tmp_path: Path) -> None:
        assert (
            output_path(tmp_path, "Song - Artist", "mp3")
            == tmp_path.resolve() / "Song - Artist.mp3"
        )

    @pytest.mark.parametrize("stem", ["../escape", "sub/dir"])
    def test_refuses_to_leave_folder(self, tmp_path: Path, stem: str) -> None:
        with pytest.raises(PathOutsideOutputDirError):
            output_path(tmp_path, stem, "mp3")
