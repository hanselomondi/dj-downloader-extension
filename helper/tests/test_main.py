import pytest

from cratedigger_helper import PROTOCOL_VERSION, __version__
from cratedigger_helper.main import main


def test_version_flag_reports_package_and_protocol(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc:
        main(["--version"])
    assert exc.value.code == 0
    out = capsys.readouterr().out
    assert __version__ in out
    assert f"protocol {PROTOCOL_VERSION}" in out


def test_no_arguments_prints_help(capsys: pytest.CaptureFixture[str]) -> None:
    assert main([]) == 0
    assert "Local helper for the CrateDigger" in capsys.readouterr().out
