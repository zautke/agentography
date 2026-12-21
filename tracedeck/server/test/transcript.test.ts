import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildIndex, decodeCursor, emptyIndex, encodeCursor, indexLine, transcriptSources, type TranscriptIndex } from "../src/transcript.js";

// One session, two representations: transcript lines tailed into events.jsonl
// (subagent lines interleaved, tagged agent_id) and the raw/ copy poacher.sweep
// writes at SessionEnd (subagent lines in raw/subagents/).
const at = (s: number): string => new Date(Date.UTC(2026, 11, 21, 10, 0, s)).toISOString();
const MAIN: Record<string, unknown>[] = [
  { type: "user", promptId: "p1", uuid: "u1", message: { role: "user", content: "first" }, timestamp: at(0) },
  { type: "assistant", uuid: "a1", message: { role: "assistant", content: [] }, timestamp: at(1) },
  { type: "assistant", uuid: "a2", message: { role: "assistant", content: [] }, timestamp: at(5) },
  { type: "user", promptId: "p2", uuid: "u2", message: { role: "user", content: "second" }, timestamp: at(10) },
  { type: "assistant", uuid: "a3", message: { role: "assistant", content: [] }, timestamp: at(11) },
];
const SUB: Record<string, unknown>[] = [
  { type: "user", isSidechain: true, agentId: "sub1", uuid: "x1", message: { role: "user", content: "sub task" }, timestamp: at(2) },
  { type: "assistant", isSidechain: true, agentId: "sub1", uuid: "x2", message: { role: "assistant", content: [] }, timestamp: at(30) },
];

function writeEvents(dir: string): void {
  const tail = (raw: Record<string, unknown>, seq: number, agentId: string | null): string =>
    JSON.stringify({ v: 1, ts: raw.timestamp, seq, session_id: "s", event: raw.type, source: "tail", tail_source: "transcript.jsonl", agent_id: agentId, raw });
  const order = [MAIN[0], MAIN[1], SUB[0], SUB[1], MAIN[2], MAIN[3], MAIN[4]] as Record<string, unknown>[];
  const hook = JSON.stringify({ v: 1, ts: at(0), seq: 0, session_id: "s", event: "PreToolUse", source: "hook", raw: { pad: "h".repeat(4096) } });
  writeFileSync(path.join(dir, "events.jsonl"), [hook, ...order.map((r, i) => tail(r, i + 1, r.agentId === "sub1" ? "sub1" : null))].join("\n") + "\n");
}

function writeRaw(dir: string): void {
  mkdirSync(path.join(dir, "raw", "subagents"), { recursive: true });
  writeFileSync(path.join(dir, "raw", "transcript.jsonl"), MAIN.map((r) => JSON.stringify(r)).join("\n") + "\n");
  writeFileSync(path.join(dir, "raw", "subagents", "agent-sub1.jsonl"), SUB.map((r) => JSON.stringify(r)).join("\n") + "\n");
}

const stats = (ix: TranscriptIndex): unknown => ({ turns: ix.turns, total: ix.total, steps: ix.steps, agents: [...ix.agents] });

describe("transcript index across representations (Codex P2, PR #13)", () => {
  it("gives equal turn stats from events.jsonl and from raw/: subagent lines do not inflate the parent turn", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "tracedeck-repr-"));
    try {
      const tail = path.join(root, "tail");
      const raw = path.join(root, "raw-only");
      mkdirSync(tail);
      mkdirSync(raw);
      writeEvents(tail);
      writeRaw(raw);
      const a = await buildIndex(emptyIndex(), await transcriptSources("tracecap", tail));
      const b = await buildIndex(emptyIndex(), await transcriptSources("tracecap", raw));
      expect(stats(a)).toEqual(stats(b));
      expect(a.turns.map((t) => [t.turnId, t.stepCount, t.endTs])).toEqual([["p1", 2, at(5)], ["p2", 1, at(11)]]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rebuilds, with no skipped or duplicated records, when raw/transcript.jsonl replaces the tailed source", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tracedeck-switch-"));
    try {
      writeEvents(dir);
      const live = await buildIndex(emptyIndex(), await transcriptSources("tracecap", dir));
      expect(live.total).toBe(7);
      writeRaw(dir); // poacher.sweep at SessionEnd
      const after = await buildIndex(live, await transcriptSources("tracecap", dir));
      const fresh = await buildIndex(emptyIndex(), await transcriptSources("tracecap", dir));
      expect(stats(after)).toEqual(stats(fresh));
      expect(after.total).toBe(7);
      // And a later build with nothing new appended reads nothing twice.
      expect(stats(await buildIndex(after, await transcriptSources("tracecap", dir)))).toEqual(stats(fresh));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

const prompt = (promptId: string, content: string): Record<string, unknown> => ({ type: "user", promptId, uuid: `u-${promptId}`, message: { role: "user", content }, timestamp: "2026-12-21T10:00:00.000Z" });

describe("transcript index", () => {
  it("opens a turn for an injected <command-name> prompt but never takes it as the title", () => {
    const ix = emptyIndex();
    indexLine(ix, { raw: prompt("p1", "<command-name>/model</command-name>"), agentId: null }, true);
    indexLine(ix, { raw: prompt("p2", "Real prompt"), agentId: null }, true);
    expect(ix.turns.map((t) => t.turnId)).toEqual(["p1", "p2"]);
    expect(ix.firstPrompt).toBe("Real prompt");
  });

  it("starts over after a scan that failed midway, instead of counting its lines twice (Codex P2, PR #10)", async () => {
    const d = mkdtempSync(path.join(tmpdir(), "tracedeck-ixfail-"));
    try {
      const file = path.join(d, "t.jsonl");
      const row = (uuid: string, type: string) => JSON.stringify({ type, uuid, message: { role: type, content: type === "user" ? "hi" : [] } }) + "\n";
      let failAt = 0;
      let seen = 0;
      const source = {
        path: file, mustContain: null, main: true,
        extract: (text: string) => {
          if (++seen === failAt) throw Object.assign(new Error("EIO: i/o error, read"), { code: "EIO" });
          return { raw: JSON.parse(text) as Record<string, unknown>, agentId: null };
        },
      };
      writeFileSync(file, row("u1", "user") + row("a1", "assistant"));
      const ix = await buildIndex(emptyIndex(), [source]);
      appendFileSync(file, row("u2", "user") + row("a2", "assistant"));
      seen = 0;
      failAt = 2; // u2 is folded in, then the read fails
      await expect(buildIndex(ix, [source])).rejects.toThrow("EIO");
      failAt = 0;
      const again = await buildIndex(ix, [source]);
      expect([again.total, again.steps, again.turns.map((t) => t.turnId)]).toEqual([4, 2, ["u1", "u2"]]);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("round-trips a cursor; NEG: rejects negative offsets and junk", () => {
    expect(decodeCursor(encodeCursor({ g: "gen", f: 1, o: 42, t: "p1", a: [["x1", "p1"]] }))).toEqual({ g: "gen", f: 1, o: 42, t: "p1", a: [["x1", "p1"]] });
    expect(decodeCursor(encodeCursor({ g: "gen", f: 0, o: -1, t: null, a: [] }))).toBeNull();
    expect(decodeCursor("%%%")).toBeNull();
  });
});
