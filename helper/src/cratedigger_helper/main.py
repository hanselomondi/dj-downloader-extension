"""Command-line entry point: ``cratedigger-helper search|download|scan|install|uninstall``.

When Chrome starts the helper it passes the extension's origin as the first
argument; the helper then runs as a Native Messaging host instead (see host.py).
"""

import argparse
import json
import logging
import shutil
import sys
from collections.abc import Callable, Sequence
from dataclasses import asdict
from pathlib import Path
from typing import Any, TextIO

from cratedigger_helper import PROTOCOL_VERSION, __version__
from cratedigger_helper.download import BITRATES_KBPS, DownloadRequest, Stage, download
from cratedigger_helper.errors import HelperError
from cratedigger_helper.filename import Track, split_names
from cratedigger_helper.host import run_host
from cratedigger_helper.install import find_executable, install, uninstall
from cratedigger_helper.scan import scan
from cratedigger_helper.search import MAX_LIMIT, SearchResult, search

EXIT_OK = 0
EXIT_ERROR = 1
CHROME_ORIGIN_PREFIX = "chrome-extension://"


def build_parser() -> argparse.ArgumentParser:
    """Create the argument parser with its subcommands."""
    parser = argparse.ArgumentParser(
        prog="cratedigger-helper",
        description="Local helper for the CrateDigger Chrome extension.",
    )
    parser.add_argument(
        "--version",
        action="version",
        version=f"%(prog)s {__version__} (protocol {PROTOCOL_VERSION})",
    )
    parser.add_argument(
        "-v", "--verbose", action="count", default=0, help="more logging (-vv for debug)"
    )
    commands = parser.add_subparsers(dest="command", metavar="COMMAND")

    p_search = commands.add_parser("search", help="search YouTube Music for a song")
    p_search.add_argument("query", help='artist first works best, e.g. "Rema Calm Down"')
    p_search.add_argument(
        "-n", "--limit", type=int, default=5, help=f"results to show (1-{MAX_LIMIT})"
    )
    p_search.add_argument("--json", action="store_true", help="print JSON")
    p_search.set_defaults(handler=_cmd_search)

    p_dl = commands.add_parser("download", help="download, convert and tag one song")
    p_dl.add_argument("video_id", help="YouTube video ID (from `search`)")
    p_dl.add_argument("--title", required=True, help="song title, without (feat. …)")
    p_dl.add_argument(
        "--artists", required=True, help='main artists, comma-separated: "Rema, Selena Gomez"'
    )
    p_dl.add_argument(
        "--feat", default="", help='featured artists, comma-separated: "Selena Gomez"'
    )
    p_dl.add_argument("--album", help="album tag (defaults to YouTube's)")
    p_dl.add_argument(
        "-o", "--out", type=Path, default=Path(), help="output folder (default: current)"
    )
    p_dl.add_argument("-f", "--format", choices=["mp3", "mp4"], default="mp3")
    p_dl.add_argument(
        "-b", "--bitrate", type=int, choices=BITRATES_KBPS, default=320, help="MP3 kbps"
    )
    p_dl.set_defaults(handler=_cmd_download)

    p_scan = commands.add_parser("scan", help="list the songs already in a folder")
    p_scan.add_argument("folder", type=Path)
    p_scan.add_argument("--no-tags", action="store_true", help="use file names only (faster)")
    p_scan.add_argument("--json", action="store_true", help="print JSON")
    p_scan.set_defaults(handler=_cmd_scan)

    p_install = commands.add_parser("install", help="register the helper with Chrome and friends")
    p_install.add_argument(
        "--executable", type=Path, help="helper command to register (default: this one)"
    )
    p_install.set_defaults(handler=_cmd_install)

    p_uninstall = commands.add_parser("uninstall", help="remove the helper's browser registration")
    p_uninstall.set_defaults(handler=_cmd_uninstall)
    return parser


def main(
    argv: Sequence[str] | None = None, *, stdout: TextIO | None = None, stderr: TextIO | None = None
) -> int:
    """Run the CLI and return a process exit code."""
    arguments = list(sys.argv[1:] if argv is None else argv)
    if arguments and arguments[0].startswith(CHROME_ORIGIN_PREFIX):
        return run_host()
    out = stdout or sys.stdout
    err = stderr or sys.stderr
    parser = build_parser()
    args = parser.parse_args(arguments)
    _configure_logging(args.verbose, err)
    handler: Callable[[argparse.Namespace, TextIO, TextIO], None] | None = getattr(
        args, "handler", None
    )
    if handler is None:
        parser.print_help(out)
        return EXIT_OK
    try:
        handler(args, out, err)
    except HelperError as exc:
        print(f"error: {exc.message}", file=err)
        return EXIT_ERROR
    return EXIT_OK


def _cmd_search(args: argparse.Namespace, out: TextIO, _err: TextIO) -> None:
    results = search(args.query, limit=args.limit)
    if args.json:
        json.dump([_result_json(r) for r in results], out, ensure_ascii=False, indent=2)
        print(file=out)
        return
    if not results:
        print("No results.", file=out)
        return
    for number, r in enumerate(results, start=1):
        artists = ", ".join(r.artists) or "unknown artist"
        details = f"[{_duration(r.duration_sec)}, {r.kind}]"
        print(f"{number}. {r.title} - {artists}  {details}  id: {r.video_id}", file=out)


def _cmd_download(args: argparse.Namespace, out: TextIO, err: TextIO) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    track = Track(
        title=args.title.strip(),
        artists=split_names(args.artists),
        featuring=split_names(args.feat),
    )
    request = DownloadRequest(
        video_id=args.video_id,
        output_dir=args.out,
        track=track,
        format=args.format,
        bitrate_kbps=args.bitrate,
        album=args.album,
    )
    result = download(request, _progress_printer(err))
    if result.skipped:
        print(f"Already exists, skipped: {result.path}", file=err)
    print(result.path, file=out)


def _cmd_scan(args: argparse.Namespace, out: TextIO, _err: TextIO) -> None:
    files = scan(args.folder, read_tags=not args.no_tags)
    if args.json:
        data = [{"path": str(f.path), "source": f.source, **_track_json(f.track)} for f in files]
        json.dump(data, out, ensure_ascii=False, indent=2)
        print(file=out)
        return
    for f in files:
        print(f"{f.track.display_name}  ({f.source}: {f.path.name})", file=out)
    print(f"{len(files)} songs found.", file=out)


def _cmd_install(args: argparse.Namespace, out: TextIO, err: TextIO) -> None:
    executable = args.executable.resolve() if args.executable else find_executable()
    for line in install(executable):
        print(line, file=out)
    print(f"Registered {executable}", file=out)
    print("Restart Chrome completely for it to notice the helper.", file=out)
    if shutil.which("ffmpeg") is None:
        print("warning: ffmpeg isn't installed; downloads will fail until it is.", file=err)


def _cmd_uninstall(_args: argparse.Namespace, out: TextIO, _err: TextIO) -> None:
    done = uninstall()
    for line in done or ["Nothing to remove: the helper wasn't registered."]:
        print(line, file=out)


def _progress_printer(err: TextIO) -> Callable[[Stage, float], None]:
    last: dict[Stage, int] = {}

    def show(stage: Stage, percent: float) -> None:
        step = int(percent) // 10 * 10  # print every 10%, per stage
        if last.get(stage) == step:
            return
        last[stage] = step
        print(f"{stage:<11} {step:>3}%", file=err)

    return show


def _result_json(result: SearchResult) -> dict[str, Any]:
    data = asdict(result)
    data["artists"] = list(result.artists)
    return data


def _track_json(track: Track) -> dict[str, Any]:
    return {
        "title": track.title,
        "artists": list(track.artists),
        "featuring": list(track.featuring),
    }


def _duration(seconds: int | None) -> str:
    if seconds is None:
        return "?:??"
    return f"{seconds // 60}:{seconds % 60:02d}"


def _configure_logging(verbosity: int, stream: TextIO) -> None:
    level = logging.WARNING if verbosity == 0 else logging.INFO if verbosity == 1 else logging.DEBUG
    logging.basicConfig(
        level=level, stream=stream, format="%(levelname)s %(name)s: %(message)s", force=True
    )
