#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
"""Gate checks for trace-prune-local.py: the docker listing is faked; deletes are real but
confined to a temp HOME."""

import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

SCRIPT = Path(__file__).with_name("trace-prune-local.py")
spec = importlib.util.spec_from_file_location("trace_prune_local", SCRIPT)
prune = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prune)

OLD = time.time() - 90 * 86400


def make_session(sink, name, mtime):
    d = sink / name
    d.mkdir(parents=True)
    f = d / "events.jsonl"
    f.write_text("x")
    os.utime(f, (mtime, mtime))
    return d


class PruneTests(unittest.TestCase):
    def run_prune(self, home, remote, *args):
        out = mock.Mock(stdout="\n".join(remote))
        with mock.patch.object(Path, "home", return_value=home), \
                mock.patch.object(prune.subprocess, "run", return_value=out):
            return prune.main(list(args))

    def test_gates(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            sink = home / "traces"
            old_mirrored = make_session(sink, "old-mirrored", OLD)
            old_unmirrored = make_session(sink, "old-unmirrored", OLD)
            fresh = make_session(sink, "fresh", time.time())
            # stale dir, fresh file inside: must be kept whole
            mixed = make_session(sink, "mixed", OLD)
            (mixed / "new.jsonl").write_text("y")
            remote = ["old-mirrored", "fresh", "mixed"]

            self.assertEqual(self.run_prune(home, remote), 0)  # dry run
            self.assertTrue(all(p.exists() for p in (old_mirrored, old_unmirrored, fresh, mixed)))

            self.assertEqual(self.run_prune(home, remote, "-a", "-q"), 0)
            self.assertFalse(old_mirrored.exists())
            self.assertTrue(all(p.exists() for p in (old_unmirrored, fresh, mixed)))

    def test_refuses_when_remote_unlistable(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            d = make_session(home / "traces", "old", OLD)
            self.assertEqual(self.run_prune(home, [], "-a"), 2)
            self.assertTrue(d.exists())

    def test_negative_bad_days_exits_2(self):
        # Deliberate error: PASS means exactly usage exit 2.
        r = subprocess.run([sys.executable, str(SCRIPT), "--days", "abc"],
                           capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 2)


if __name__ == "__main__":
    unittest.main()
