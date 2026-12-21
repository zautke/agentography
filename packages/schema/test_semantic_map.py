#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Golden-fixture check: every attribute/span/event/metric an org emitter produces must be in semantic-map.json.

Run: uv run --script packages/schema/test_semantic_map.py
Fixtures: live Tempo/Prometheus captures (fixtures/), plus attribute sets computed at test time from the
emitters' own code: agy hook span_fields, tracecap schema builders, collector.langfuse.yaml, copilot-otel-bridge.
"""
import importlib.util
import json
import pathlib
import re
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parent.parent
MAP = json.loads((HERE / "semantic-map.json").read_text(encoding="utf-8"))
SNAP = json.loads((HERE / "semconv-snapshot.json").read_text(encoding="utf-8"))["ids"]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def prom_stem(name: str) -> str:
    """OTel metric name -> Prometheus stem (dots to underscores)."""
    return name.replace(".", "_")


def unmapped(signal: str, names) -> list[str]:
    """Names of `signal` not covered by an exact or prefix entry of the map."""
    es = [e for e in MAP["entries"] if e["signal"] == signal]
    exact = {e["name"] for e in es if e.get("match", "exact") == "exact"}
    prefixes = tuple(e["name"] for e in es if e.get("match") == "prefix")
    if signal == "metric":  # fixture names are Prometheus-exported: stem + unit/type suffixes
        exact = {prom_stem(n) for n in exact}
        prefixes = tuple(prom_stem(p) for p in prefixes)
        # Prometheus inserts the unit before _total (active_time.total -> active_time_seconds_total): drop unit tokens.
        # ponytail: suffix-tolerant match (stem or stem_<suffix>); exact unit mapping if names start to collide
        def hit(n):
            m = re.sub(r"_(seconds|milliseconds|USD|bytes)(?=_|$)", "", n)
            return n.startswith(prefixes) or any(x == s or x.startswith(s + "_") for s in exact for x in (n, m))
        return sorted(n for n in set(names) if not hit(n))
    return sorted(n for n in set(names) if n not in exact and not n.startswith(prefixes))


def agy_fixture():
    hook = load("agy_hook", REPO / "tracecap/agy/agy_otel_hook.py")
    full = {"conversationId": "c", "rootConversationId": "r", "modelName": "m", "stepIdx": 1, "invocationNum": 0,
            "initialNumSteps": 1, "executionNum": 0, "terminationReason": "NO_TOOL_CALL", "fullyIdle": True,
            "lastUserInput": "hi", "error": "boom", "toolCall": {"id": "t1", "name": "run_command", "args": {}}}
    row = {"model": "m", "input_tokens": 1, "output_tokens": 1, "thinking_tokens": 1, "cache_read_tokens": 1, "cache_write_tokens": 1}
    attrs, spans = set(), set()
    for ev in hook.EVENTS:
        name, a, _ = hook.span_fields(ev, full, row)
        attrs |= set(a)
        spans.add(name)
    return attrs | {"service.name", "host.name"}, spans  # resource set in export()


def tracecap_fixture():
    sys.path.insert(0, str(REPO / "tracecap"))
    from tracecap import schema
    keys = set(schema.build_hook_envelope({}, 1)) | set(schema.build_tail_envelope({}, "s", "main", 1, 1))
    keys |= set(schema.build_marker("x", "s", 1, {}))
    return keys


def collector_fixture():
    text = (REPO / "tracedeck/otel/collector.langfuse.yaml").read_text(encoding="utf-8")
    return set(re.findall(r'attributes\["([^"]+)"\]', text))


def legacy_hook_fixture():
    src = pathlib.Path(r"C:/Users/me/dev/fintech-marketplace/copilot-otel-bridge/src")
    if not src.is_dir():
        return None
    found = set()
    for f in ("otel.ts", "span-assembler.ts"):
        found |= set(re.findall(r"'((?:gen_ai|github\.copilot|error|host|os|service)\.[a-z_.]+)'", (src / f).read_text(encoding="utf-8")))
    return found


def fx(name):
    return json.loads((HERE / "fixtures" / name).read_text(encoding="utf-8"))


class Coverage(unittest.TestCase):
    def test_claude_code_live_tempo(self):
        f = fx("claude-code-tempo.json")
        self.assertEqual(unmapped("attribute", f["attribute"]), [])
        self.assertEqual(unmapped("span", f["span"]), [])

    def test_live_prometheus_metrics(self):
        self.assertEqual(unmapped("metric", fx("prometheus-metrics.json")["metric"]), [])

    def test_agy_hook(self):
        attrs, spans = agy_fixture()
        self.assertEqual(unmapped("attribute", attrs), [])
        self.assertEqual(unmapped("span", spans), [])

    def test_tracecap_envelope(self):
        self.assertEqual(unmapped("log", tracecap_fixture()), [])

    def test_collector_langfuse_overlay(self):
        self.assertEqual(unmapped("attribute", collector_fixture()), [])

    def test_legacy_hook_bridge(self):
        found = legacy_hook_fixture()
        if found is None:
            self.skipTest("fintech-marketplace checkout absent on this host")
        self.assertEqual(unmapped("attribute", found), [])

    def test_negative_unmapped_attribute_fails(self):
        """Deliberate error: one unmapped name in an otherwise mapped set. PASS = exactly that failure."""
        self.assertEqual(unmapped("attribute", ["gen_ai.request.model", "zz.unmapped.attribute"]), ["zz.unmapped.attribute"])


class MapIntegrity(unittest.TestCase):
    def test_entries_well_formed(self):
        seen = set()
        for e in MAP["entries"]:
            key = (e["name"], e["signal"])
            self.assertNotIn(key, seen, key)
            seen.add(key)
            self.assertIn(e["signal"], MAP["header"]["signals"], key)
            self.assertTrue(e["emitters"], key)
            if e["class"] == "A":
                self.assertTrue({"name", "version", "stability", "relation"} <= set(e["semconv"]), key)
            else:
                self.assertEqual(e["class"], "B", key)
                self.assertTrue(e["custom_reason"].strip(), key)

    def test_class_a_names_exist_upstream_with_stability(self):
        for e in (e for e in MAP["entries"] if e["class"] == "A"):
            sc = e["semconv"]
            ref = SNAP.get(sc["name"]) or SNAP.get("span:" + sc["name"])
            self.assertIsNotNone(ref, f"{e['name']}: {sc['name']} not in pinned semconv")
            self.assertEqual(sc["stability"], ref["stability"], e["name"])
            self.assertEqual(bool(sc.get("deprecated")), bool(ref.get("deprecated")), e["name"])

    def test_counts_header(self):
        n_a = sum(e["class"] == "A" for e in MAP["entries"])
        self.assertEqual(MAP["header"]["counts"], {"entries": len(MAP["entries"]), "A": n_a, "B": len(MAP["entries"]) - n_a})


if __name__ == "__main__":
    unittest.main()
