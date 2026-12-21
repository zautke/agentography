#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
"""Ship largo's Claude Code trace sinks to the adagio TraceDeck host.

largo captures verbatim traces to local JSONL sinks. TraceDeck (the dashboard)
runs in a container on adagio and reads its sinks through bind mounts of
adagio's own filesystem. Bind mounts resolve on the daemon host, so largo's
files are invisible to it until they are physically copied across.

Two capture planes, two sinks, mapped to TraceDeck's two mounts:
  legacy    ~/.claude-traces -> C:/Users/me/.legacy-traces  (/traces/legacy)
  tracecap  ~/traces         -> C:/Users/me/.claude-traces  (/traces/current)
The plane must match the destination: TraceDeck picks its parser from which
mount a session came from, so crossing them yields sessions with null cwd.

Transport: tar over SSH into native Windows tar, then a remote Docker chmod of
the shipped files only. Never `chmod -R` the whole sink: a recursive chmod over
the bind mount every minute stalled adagio's Docker engine past its watchdog
timeout (INC-2026-10-005, 2026-10-24).

Incremental: a per-plane marker records the last successful sync; only files
newer than the marker ship. First run (no marker) ships the last 3 days.
Never deletes on the remote: tar -x only adds or overwrites.
"""
from __future__ import annotations

import argparse
import base64
import os
import sys
import tarfile
import time
import subprocess
from datetime import datetime, timezone
from pathlib import Path

HOST_DEFAULT = "adagio"
FIRST_RUN_DAYS = 3
ATTEMPTS = 3
RETRY_DELAY_S = 10

CONTEXT_SCRIPT = ("cd /dst && tar -xzvf - >/tmp/x; rc=$?; "
                  "xargs -r chmod a+rX </tmp/x; exit $rc")


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def default_planes() -> list[tuple[str, Path, str]]:
    home = Path.home()
    return [
        ("legacy", home / ".claude-traces", "C:/Users/me/.legacy-traces"),
        ("tracecap", home / "traces", "C:/Users/me/.claude-traces"),
    ]


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="trace-sync-adagio.py",
        description="Sync largo's Claude Code trace sinks to the adagio TraceDeck host "
                    "via the SSH channel (native Windows tar, then remote container "
                    "permission repair). By default both capture planes are synced: "
                    "legacy ~/.claude-traces -> C:/Users/me/.legacy-traces, "
                    "tracecap ~/traces -> C:/Users/me/.claude-traces.",
        epilog="Exit codes: 0 all planes synced; 2 bad usage; otherwise the last "
               "failed transfer's code.")
    p.add_argument("-s", "--source", type=Path, help="sync only this local sink (requires --dest)")
    p.add_argument("-d", "--dest", help="remote sink path, Windows form (e.g. C:/Users/me/x)")
    p.add_argument("-H", "--host", default=HOST_DEFAULT, help="SSH host (default: %(default)s)")
    p.add_argument("-c", "--context", default="", help="use Docker transport with this context instead of SSH")
    p.add_argument("-t", "--state-dir", type=Path, default=None,
                   help="marker and lock directory (default: ~/.agents/local/state)")
    p.add_argument("-f", "--full", action="store_true", help="ignore markers, ship everything")
    p.add_argument("-n", "--dry-run", action="store_true", help="list what would transfer, change nothing")
    p.add_argument("-q", "--quiet", action="store_true", help="suppress per-run stats")
    return p


def pid_alive(pid: int) -> bool:
    if sys.platform == "win32":  # os.kill(pid, 0) is CTRL_C_EVENT there
        import ctypes
        k32 = ctypes.windll.kernel32
        h = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return False
        code = ctypes.c_ulong()
        k32.GetExitCodeProcess(h, ctypes.byref(code))
        k32.CloseHandle(h)
        return code.value == 259  # STILL_ACTIVE
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def acquire_lock(lock: Path) -> bool:
    """Single-runner lock; a lock whose holder is gone is reaped once.

    The LaunchAgent fires every 60s and a first sync can outlive that.
    2026-09-18: a crash left the dir behind and wedged the sync for a month.
    """
    for attempt in (1, 2):
        try:
            lock.mkdir()
            (lock / "pid").write_text(str(os.getpid()))
            return True
        except FileExistsError:
            if attempt == 2:
                return False
            try:
                holder = int((lock / "pid").read_text().strip())
            except (OSError, ValueError):
                holder = 0
            if holder and pid_alive(holder):
                return False
            print(f"{now()} reaping stale lock (holder={holder or 'none'})", file=sys.stderr)
            release_lock(lock)
    return False


def release_lock(lock: Path) -> None:
    for child in lock.glob("*"):
        child.unlink(missing_ok=True)
    try:
        lock.rmdir()
    except OSError:
        pass


def select_files(src: Path, marker: Path, full: bool) -> list[str]:
    """Relative './x/y' paths of regular files, like `find . -type f <pred>`."""
    if full:
        keep = lambda st: True  # noqa: E731
    elif marker.is_file():
        ref = marker.stat().st_mtime_ns
        keep = lambda st: st.st_mtime_ns > ref  # noqa: E731
    else:
        cutoff = time.time() - FIRST_RUN_DAYS * 86400
        keep = lambda st: st.st_mtime > cutoff  # noqa: E731
    out = []
    for root, _dirs, names in os.walk(src):
        for name in names:
            path = Path(root) / name
            try:
                if path.is_symlink() or not path.is_file():
                    continue
                if keep(path.stat()):
                    out.append("./" + path.relative_to(src).as_posix())
            except OSError:
                continue  # vanished mid-scan
    return sorted(out)


def encode_ps(command: str) -> str:
    return base64.b64encode(command.encode("utf-16le")).decode()


def remote_extract_command(dest: str) -> str:
    dest = dest.replace("'", "''")
    return ("$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='Stop'; "
            f"$p='{dest}'; New-Item -ItemType Directory -Force -Path $p | Out-Null; "
            "& tar.exe -xzf - -C $p; exit $LASTEXITCODE")


def remote_chmod_command(dest: str) -> str:
    dest = dest.replace("'", "''")
    # stdin is the shipped paths (files + their dirs), NUL-split in the container
    return ("$ProgressPreference='SilentlyContinue'; "
            f"& docker run --rm -i -v '{dest}:/dst' alpine sh -c "
            "'cd /dst && tr ''\\n'' ''\\000'' | xargs -0 -r chmod a+rX'; exit $LASTEXITCODE")


def ssh_argv(host: str, encoded: str, extra: tuple[str, ...] = ()) -> list[str]:
    return ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", *extra, host,
            f"powershell -NoProfile -EncodedCommand {encoded}"]


def run_with_stdin(argv: list[str], writer) -> int:
    proc = subprocess.Popen(argv, stdin=subprocess.PIPE)
    try:
        writer(proc.stdin)
    except BrokenPipeError:
        pass  # remote died early; its exit code is the verdict
    finally:
        try:
            proc.stdin.close()
        except BrokenPipeError:
            pass
    return proc.wait()


def write_tar(src: Path, files: list[str]):
    def writer(stream) -> None:
        # Active sessions delete files between scan and tar; skip those and
        # still emit a valid archive. The remote extraction's code decides.
        with tarfile.open(fileobj=stream, mode="w|gz") as tar:
            for rel in files:
                try:
                    tar.add(src / rel[2:], arcname=rel, recursive=False)
                except OSError:
                    pass
    return writer


def write_lines(lines: list[str]):
    def writer(stream) -> None:
        stream.write(("\n".join(lines) + "\n").encode())
    return writer


def ship(args, src: Path, dest: str, files: list[str]) -> int:
    if args.context:
        transport = ["docker", "--context", args.context, "run", "--rm", "-i",
                     "-v", f"{dest}:/dst", "alpine", "sh", "-c", CONTEXT_SCRIPT]
    else:
        transport = ssh_argv(args.host, encode_ps(remote_extract_command(dest)),
                             ("-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3"))
    rc = 0
    for i in range(1, ATTEMPTS + 1):
        rc = run_with_stdin(transport, write_tar(src, files))
        if rc == 0 and not args.context:
            dirs = {f.rsplit("/", 1)[0] for f in files}
            rc = run_with_stdin(ssh_argv(args.host, encode_ps(remote_chmod_command(dest))),
                                write_lines(files + sorted(dirs)))
        if rc == 0:
            break
        print(f"{now()} transfer attempt {i}/{ATTEMPTS} failed (rc={rc})", file=sys.stderr)
        if i < ATTEMPTS:
            time.sleep(RETRY_DELAY_S)
    return rc


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if bool(args.source) != bool(args.dest):
        parser.error("--source and --dest must be given together")
    planes = [("custom", args.source, args.dest)] if args.source else default_planes()

    state = args.state_dir or Path.home() / ".agents" / "local" / "state"
    state.mkdir(parents=True, exist_ok=True)
    lock = state / "trace-sync.lock"
    if not acquire_lock(lock):
        print(f"{now()} another sync is running, exiting", file=sys.stderr)
        return 0
    overall = 0
    try:
        for name, src, dest in planes:
            if not src.is_dir():
                print(f"{now()} [{name}] source sink missing, skipped: {src}", file=sys.stderr)
                continue
            marker = state / f"trace-sync-{name}.marker"
            stamp = state / f"trace-sync-{name}.marker.next"
            # Stamp the window start BEFORE scanning so files written mid-run
            # are picked up next time rather than skipped.
            stamp.write_text("")
            files = select_files(src, marker, args.full)
            if not files:
                if not args.quiet:
                    print(f"{now()} [{name}] up to date")
                os.replace(stamp, marker)
                continue
            if args.dry_run:
                print(f"{now()} [{name}] would ship {len(files)} file(s):")
                print("\n".join(files))
                stamp.unlink(missing_ok=True)
                continue
            rc = ship(args, src, dest, files)
            if rc == 0:
                os.replace(stamp, marker)
                if not args.quiet:
                    print(f"{now()} [{name}] shipped {len(files)} file(s)")
            else:
                stamp.unlink(missing_ok=True)
                overall = rc
    finally:
        release_lock(lock)
    return overall


if __name__ == "__main__":
    sys.exit(main())
