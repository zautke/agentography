#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
"""Prune local Claude Code trace sinks on largo, keeping the adagio mirror whole.

largo is permanently disk-constrained; the two sinks (~/traces and
~/.claude-traces) grow without bound and are already mirrored to adagio by
trace-sync-adagio.py, which never deletes on either side. Once a session is
confirmed present on adagio, the local copy is pure duplication.

Safety gates, all of which must pass before a directory is removed:
  1. No file in the session directory is newer than --days.
  2. A directory of the same name exists in the corresponding remote sink.
  3. --apply was passed. The default is a dry run.

The remote is never modified. TraceDeck reads the adagio copies, so pruning
here does not remove anything from the dashboard.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import time
from pathlib import Path

CONTEXT_DEFAULT = "adagio-ssh"
DAYS_DEFAULT = 30
REMOTE_TIMEOUT_S = 90


def default_planes() -> list[tuple[str, Path, str]]:
    """(plane, local sink, path of the same sink inside the tracedeck-app container)."""
    home = Path.home()
    return [
        ("tracecap", home / "traces", "/traces/current"),
        ("legacy", home / ".claude-traces", "/traces/legacy"),
    ]


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="trace-prune-local.py",
        description="Remove local trace session directories that are older than a "
                    "cutoff AND already present in the adagio mirror. Dry run unless "
                    "--apply is given.",
        epilog="Exit codes: 0 completed (dry run or apply); 2 bad usage, or the "
               "remote mirror could not be listed (nothing deleted).")
    p.add_argument("-d", "--days", type=int, default=DAYS_DEFAULT,
                   help="keep sessions touched within the last n days (default: %(default)s)")
    p.add_argument("-c", "--context", default=CONTEXT_DEFAULT,
                   help="Docker context for the remote check (default: %(default)s)")
    p.add_argument("-a", "--apply", action="store_true", help="actually delete; without this, only report")
    p.add_argument("-q", "--quiet", action="store_true", help="summary only, no per-session lines")
    return p


def list_remote(context: str, remote_path: str) -> set[str]:
    """Session ids as TraceDeck's own mount serves them; empty set on any failure."""
    try:
        out = subprocess.run(
            ["docker", "--context", context, "exec", "tracedeck-app",
             "sh", "-c", f"ls -1 {remote_path} 2>/dev/null"],
            capture_output=True, text=True, timeout=REMOTE_TIMEOUT_S)
    except (OSError, subprocess.TimeoutExpired):
        return set()
    return {line for line in out.stdout.splitlines() if line}


def tree_stats(path: Path) -> tuple[float, int]:
    """(newest file mtime or 0.0 when there is no file, total bytes). The newest
    file decides: a stale dir holding fresh files must be kept whole."""
    newest, size = 0.0, 0
    for f in path.rglob("*"):
        try:
            if f.is_file():
                st = f.stat()
                newest, size = max(newest, st.st_mtime), size + st.st_size
        except OSError:
            continue
    return newest, size


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.days < 0:
        parser.error(f"--days must be a non-negative integer, got: {args.days}")

    def log(msg: str) -> None:
        if not args.quiet:
            print(msg)

    cutoff = time.time() - args.days * 86400
    candidates = removed = freed = 0
    for name, src, remote_path in default_planes():
        if not src.is_dir():
            log(f"[{name}] local sink missing, skipped: {src}")
            continue
        remote = list_remote(args.context, remote_path)
        if not remote:
            print(f"[{name}] could not list remote sink {remote_path} - refusing to prune", file=sys.stderr)
            return 2
        log(f"[{name}] remote holds {len(remote)} sessions")
        for d in sorted(p for p in src.iterdir() if p.is_dir()):
            newest, size = tree_stats(d)
            if newest >= cutoff:
                continue
            candidates += 1
            if d.name not in remote:
                log(f"[{name}] SKIP (not on remote) {d.name}")
                continue
            if args.apply:
                try:
                    shutil.rmtree(d)
                except OSError:
                    print(f"[{name}] FAILED to remove {d.name}", file=sys.stderr)
                    continue
                log(f"[{name}] removed {d.name}")
            else:
                log(f"[{name}] would remove {d.name}")
            removed += 1
            freed += size
    print(f"{'apply' if args.apply else 'dry run'}: {removed}/{candidates} session dirs older "
          f"than {args.days} days and mirrored; {'freed' if args.apply else 'would free'} "
          f"{freed / 1073741824:.1f} GiB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
