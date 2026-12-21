import { describe, expect, it } from "vitest";
import { coerceRecord, type FacsimileRecord } from "./api";
import { buildBlocks, multiEdits, navTarget, nestedBlocks, resolveBlock, topKeyOf, turnNavKey, turnStarts } from "./facsimile";

const rec = (uuid: string, raw: Record<string, unknown>, extra: Partial<FacsimileRecord> = {}): FacsimileRecord => ({
  uuid,
  turnId: "t1",
  ts: "2026-12-21T10:00:00Z",
  type: (raw.type as string) ?? null,
  role: null,
  isSidechain: false,
  agentId: null,
  raw,
  ...extra,
});

const OPTS = { showMeta: false, nestSidechains: true };

describe("facsimile record -> block mapping", () => {
  it("renders a typed user prompt (string content)", () => {
    const blocks = buildBlocks([rec("u1", { type: "user", message: { role: "user", content: "fix the bug" } })], OPTS);
    expect(blocks).toMatchObject([{ kind: "user", text: "fix the bug" }]);
  });

  it("pairs tool_use with its tool_result into one card, carrying is_error and images", () => {
    const blocks = buildBlocks(
      [
        rec("a1", { type: "assistant", message: { content: [{ type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls" } }] } }),
        rec("u2", {
          type: "user",
          message: {
            content: [
              {
                type: "tool_result",
                tool_use_id: "tu1",
                is_error: true,
                content: [
                  { type: "text", text: "boom" },
                  { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
                ],
              },
            ],
          },
        }),
      ],
      OPTS,
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      kind: "tool",
      name: "Bash",
      toolUseId: "tu1",
      result: { isError: true, text: "boom", images: [{ mediaType: "image/png", data: "AAAA" }] },
    });
  });

  it("collapses thinking and redacted_thinking", () => {
    const blocks = buildBlocks(
      [rec("a1", { type: "assistant", message: { content: [{ type: "thinking", thinking: "hmm" }, { type: "redacted_thinking", data: "x" }] } })],
      OPTS,
    );
    expect(blocks.map((b) => b.kind === "thinking" && b.redacted)).toEqual([false, true]);
  });

  it("emits a compaction divider at compact_boundary", () => {
    const blocks = buildBlocks(
      [rec("s1", { type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto" } }, { type: "system" })],
      OPTS,
    );
    expect(blocks).toMatchObject([{ kind: "compaction", trigger: "auto" }]);
  });

  it("nests sidechain records per agent at the first spawn point", () => {
    const side = (u: string) =>
      rec(u, { type: "assistant", message: { content: [{ type: "text", text: u }] } }, { isSidechain: true, agentId: "ag1" });
    const blocks = buildBlocks(
      [side("s1"), rec("m1", { type: "assistant", message: { content: [{ type: "text", text: "main" }] } }), side("s2")],
      OPTS,
    );
    expect(blocks.map((b) => b.kind)).toEqual(["sidechain", "text"]);
    const group = blocks[0];
    expect(group?.kind === "sidechain" && group.records.map((r) => r.uuid)).toEqual(["s1", "s2"]);
    // Lazily expanded inside: built without nesting.
    const inner = group?.kind === "sidechain" ? buildBlocks(group.records, { ...OPTS, nestSidechains: false }) : [];
    expect(inner.map((b) => b.kind)).toEqual(["text", "text"]);
  });

  it("meta toggle hides meta records by default and shows them when on", () => {
    const records = [
      rec("m1", { type: "attachment", attachment: { type: "x" } }),
      rec("m2", { type: "user", isMeta: true, message: { content: "caveat" } }),
      rec("s1", { type: "system", subtype: "turn_duration" }, { type: "system" }),
    ];
    expect(buildBlocks(records, OPTS)).toHaveLength(0);
    expect(buildBlocks(records, { ...OPTS, showMeta: true }).map((b) => b.kind)).toEqual(["meta", "meta", "meta"]);
  });

  it("gives every block a unique key and indexes turn starts", () => {
    const blocks = buildBlocks(
      [
        rec("a1", { type: "assistant", message: { content: [{ type: "text", text: "x" }] } }),
        rec("a1", { type: "assistant", message: { content: [{ type: "text", text: "x" }] } }, { turnId: "t2" }),
      ],
      OPTS,
    );
    expect(new Set(blocks.map((b) => b.key)).size).toBe(2);
    expect([...turnStarts(blocks)]).toEqual([
      ["t1", 0],
      ["t2", 1],
    ]);
  });

  // Negative tests: PASS = the bad record renders as exactly one raw block, no throw.
  it("NEGATIVE: a malformed wire record becomes one raw block", () => {
    const bad = coerceRecord({ nope: 1 }, 0);
    expect(bad.type).toBe("malformed");
    expect(() => buildBlocks([bad], OPTS)).not.toThrow();
    expect(buildBlocks([bad], OPTS)).toMatchObject([{ kind: "raw" }]);
  });

  it("keeps a meta record whose uuid is null (server contract) instead of calling it malformed", () => {
    const a = coerceRecord({ uuid: null, type: "file-history-snapshot", role: "meta", raw: { type: "file-history-snapshot" } }, 0);
    const b = coerceRecord({ uuid: null, type: "file-history-snapshot", role: "meta", raw: { type: "file-history-snapshot" } }, 1);
    expect(a.type).toBe("file-history-snapshot");
    expect(a.uuid).toMatch(/^noid-/);
    expect(a.uuid).not.toBe(b.uuid);
  });

  it("NEGATIVE: an assistant record with non-array content becomes one raw block", () => {
    const blocks = buildBlocks([rec("a1", { type: "assistant", message: { content: 42 } })], OPTS);
    expect(blocks).toMatchObject([{ kind: "raw", uuid: "a1" }]);
  });
});

describe("nested (sidechain) step selection (Codex P2, BlockView)", () => {
  const side = (u: string) =>
    rec(u, { type: "assistant", message: { content: [{ type: "text", text: u }] } }, { isSidechain: true, agentId: "ag1", turnId: "t2" });
  const blocks = buildBlocks([rec("m1", { type: "assistant", message: { content: [{ type: "text", text: "main" }] } }), side("s1"), side("s2")], OPTS);
  const group = blocks[1];

  it("namespaces nested keys under the sidechain key and resolves them for the StepInspector", () => {
    expect(group?.kind).toBe("sidechain");
    if (group?.kind !== "sidechain") return;
    const inner = nestedBlocks(group, false);
    expect(inner.map((b) => b.key)).toEqual(["sc-ag1/a-s1-0", "sc-ag1/a-s2-0"]);
    const picked = resolveBlock(blocks, "sc-ag1/a-s2-0", false);
    expect(picked).toMatchObject({ kind: "text", uuid: "s2", turnId: "t2", text: "s2" });
    expect(topKeyOf("sc-ag1/a-s2-0")).toBe("sc-ag1");
    expect(resolveBlock(blocks, blocks[0]!.key, false)?.uuid).toBe("m1");
  });

  it("NEGATIVE: an unknown nested key resolves to null, not to the group", () => {
    expect(resolveBlock(blocks, "sc-ag1/a-nope-0", false)).toBeNull();
    expect(resolveBlock(blocks, "sc-nope/a-s1-0", false)).toBeNull();
    expect(resolveBlock(blocks, null, false)).toBeNull();
  });
});
describe("multiEdits (Codex P2, PR #14)", () => {
  it("returns well-formed edits", () => {
    expect(multiEdits([{ old_string: "a", new_string: "b", replace_all: true }])).toEqual([{ old_string: "a", new_string: "b" }]);
  });

  it("NEGATIVE: a malformed list yields null (raw fallback) and never throws", () => {
    for (const bad of [[null], [{ old_string: "a" }], ["x"], undefined, {}]) expect(multiEdits(bad)).toBeNull();
  });
});
describe("turnNavKey (Codex P2, PR #14)", () => {
  it("changes when the same turn is chosen again from a step or after clearing", () => {
    expect(turnNavKey("t1", null)).not.toBe(turnNavKey("t1", "s1"));
    expect(turnNavKey(null, null)).not.toBe(turnNavKey("t1", null));
  });

  it("NEGATIVE: moving between steps of one turn is not a turn navigation", () => {
    expect(turnNavKey("t1", "s1")).toBe(turnNavKey("t1", "s2"));
  });
});
describe("navTarget and unshown content (Codex P2, PR #14)", () => {
  const text = (uuid: string, turnId: string) => rec(uuid, { type: "assistant", message: { content: [{ type: "text", text: uuid }] } }, { turnId });
  const blocks = buildBlocks([text("a", "t1"), text("b", "t2"), text("c", "t2"), text("d", "t3")], OPTS);
  const go = (stepIndex: number, turn: string | null, d: number, turnwise: boolean) => navTarget(blocks, turnStarts(blocks), { stepIndex, turn }, d, turnwise)?.uuid;

  it("moves from the selected turn when no step is selected", () => {
    expect([go(-1, "t2", 1, true), go(-1, "t2", -1, true), go(-1, "t2", 1, false)]).toEqual(["d", "a", "b"]);
  });

  it("moves from the selected step, clamps at the ends, and starts at the top with no selection", () => {
    expect([go(2, "t2", 1, true), go(2, "t2", 1, false), go(3, "t3", 1, true), go(0, "t1", -1, false), go(-1, null, 1, true), go(-1, null, 1, false)]).toEqual(["d", "d", "d", "a", "a", "a"]);
    expect(navTarget([], new Map(), { stepIndex: -1, turn: null }, 1, true)).toBeNull();
  });

  it("NEGATIVE: malformed and unknown content entries surface as one raw block, beside what can be shown", () => {
    const kinds = (type: string, content: unknown[]) => buildBlocks([rec("m", { type, message: { content } })], OPTS).map((b) => b.kind);
    expect(kinds("assistant", [null])).toEqual(["raw"]);
    expect(kinds("assistant", [{ type: "text", text: "hi" }, { type: "server_tool_use" }, 7])).toEqual(["text", "raw"]);
    expect(kinds("user", [{ type: "text", text: "hi" }, { type: "document" }])).toEqual(["user", "raw"]);
    expect(kinds("user", [{ type: "image", source: { type: "url" } }])).toEqual(["raw"]);
  });
});