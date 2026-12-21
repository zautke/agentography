#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
"""Transport, marker, lock and usage checks for trace-sync-adagio.py. No remote writes:
subprocess.Popen is replaced by a recorder."""

import base64
import importlib.util
import io
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest import mock

SCRIPT = Path(__file__).with_name("trace-sync-adagio.py")
spec = importlib.util.spec_from_file_location("trace_sync_adagio", SCRIPT)
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)


class FakeStdin(io.BytesIO):
    def close(self):  # keep the bytes readable after the writer closes
        self.closed_flag = True


def recorder(rc):
    calls = []

    class FakePopen:
        def __init__(self, argv, stdin=None):
            self.argv, self.stdin = argv, FakeStdin()
            calls.append(self)

        def wait(self):
            return rc

    return calls, FakePopen


def decoded(call):
    return base64.b64decode(call.argv[-1].split()[-1]).decode("utf-16le")


class TraceSyncTests(unittest.TestCase):
    def run_sync(self, tmp, rc, extra=()):
        home = Path(tmp)
        session = home / "traces" / "session"
        session.mkdir(parents=True)
        (session / "events.jsonl").write_bytes(b'{"seq":1}\n')
        calls, popen = recorder(rc)
        with mock.patch.object(Path, "home", return_value=home), \
                mock.patch.object(sync.subprocess, "Popen", popen), \
                mock.patch.object(sync.time, "sleep"):
            code = sync.main(list(extra))
        return home, calls, code

    def test_native_transport_and_marker(self):
        for failure in (False, True):
            with self.subTest(failure=failure), tempfile.TemporaryDirectory() as tmp:
                home, calls, code = self.run_sync(tmp, 23 if failure else 0)
                self.assertEqual(code, 23 if failure else 0)
                # Failure: every attempt is an extraction and the chmod never runs.
                self.assertEqual(len(calls), 3 if failure else 2)
                for c in calls[:3] if failure else calls[:1]:
                    self.assertIn("powershell -NoProfile -EncodedCommand", c.argv[-1])
                    self.assertIn("tar.exe -xzf -", decoded(c))
                    self.assertNotIn("docker", decoded(c))
                with tarfile.open(fileobj=io.BytesIO(calls[0].stdin.getvalue())) as archive:
                    self.assertEqual(archive.extractfile("./session/events.jsonl").read(),
                                     b'{"seq":1}\n')
                if not failure:
                    repair = decoded(calls[1])
                    self.assertIn("docker run --rm -i -v", repair)
                    self.assertIn("xargs -0 -r chmod a+rX", repair)
                    self.assertNotIn("chmod -R", repair)  # INC-2026-10-005
                    shipped = calls[1].stdin.getvalue().decode().splitlines()
                    self.assertIn("./session/events.jsonl", shipped)
                    self.assertIn("./session", shipped)
                state = home / ".agents/local/state"
                self.assertEqual((state / "trace-sync-tracecap.marker").exists(), not failure)
                self.assertFalse((state / "trace-sync-tracecap.marker.next").exists())
                self.assertFalse((state / "trace-sync.lock").exists())

    def test_dry_run_changes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            home, calls, code = self.run_sync(tmp, 0, ("-n",))
            self.assertEqual((code, calls), (0, []))
            self.assertFalse((home / ".agents/local/state/trace-sync-tracecap.marker").exists())

    def test_stale_lock_is_reaped(self):
        with tempfile.TemporaryDirectory() as tmp:
            lock = Path(tmp) / "trace-sync.lock"
            lock.mkdir()
            (lock / "pid").write_text("999999999")
            self.assertTrue(sync.acquire_lock(lock))
            self.assertEqual((lock / "pid").read_text(), str(os.getpid()))
            self.assertFalse(sync.acquire_lock(lock))  # live holder (us) keeps it
            sync.release_lock(lock)
            self.assertFalse(lock.exists())

    def test_negative_source_without_dest_exits_2(self):
        # Deliberate error: PASS means exactly usage exit 2 and nothing shipped.
        r = subprocess.run([sys.executable, str(SCRIPT), "--source", "x"],
                           capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 2)
        self.assertIn("must be given together", r.stderr)


if __name__ == "__main__":
    unittest.main()
