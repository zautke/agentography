#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.9"
# dependencies = ["opentelemetry-sdk", "opentelemetry-exporter-otlp-proto-http"]
# ///
"""Run the whole tracecap test suite; exit 1 if any file fails.

    uv run tracecap/run_tests.py            # all suites
    uv run tracecap/run_tests.py -v         # show each suite's output

The opentelemetry deps above exist only for agy/test_agy_otel_hook.py.
"""
import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SUITES = [
    "tracecap/tests/test_tracecap.py",
    "tracecap/tests/test_hook_protocol.py",
    "scripts/test_trace_curate.py",
    "scripts/test_trace_sync_adagio.py",
    "scripts/test_trace_prune_local.py",
    "agy/test_agy_otel_hook.py",
]


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("-v", "--verbose", action="store_true", help="print each suite's output")
    args = p.parse_args()
    failed = []
    for suite in SUITES:
        r = subprocess.run([sys.executable, str(ROOT / suite)], cwd=ROOT,
                           capture_output=not args.verbose, text=True)
        print(f"{'PASS' if r.returncode == 0 else 'FAIL'}  {suite}")
        if r.returncode:
            failed.append(suite)
            if not args.verbose:
                print((r.stdout or "")[-1500:], (r.stderr or "")[-1500:], sep="\n")
    print(f"{len(SUITES) - len(failed)}/{len(SUITES)} suites passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
