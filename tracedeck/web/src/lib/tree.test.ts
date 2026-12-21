import { describe, expect, it } from "vitest";
import { SessionSummary } from "../types/dashEvent";
import { DEFAULT_FILTERS } from "./sessionFilters";
import { flattenTree, type TreeInput } from "./tree";

const NOW = Date.parse("2026-12-21T12:00:00Z");
const s = (id: string, over: Record<string, unknown> = {}) =>
  SessionSummary.parse({
    sessionId: id,
    sinks: ["tracecap", "legacy"],
    status: "ended",
    lastSeq: 100,
    cwd: "C:\\dev\\alpha",
    startedAt: "2026-12-21T09:00:00Z",
    lastTs: "2026-12-21T11:00:00Z",
    projectId: "alpha",
    ...over,
  });

const base = (over: Partial<TreeInput> = {}): TreeInput => ({
  sessions: [s("a1"), s("a2", { status: "live", lastTs: "2026-12-21T10:00:00Z" }), s("b1", { projectId: "beta", cwd: "C:\\dev\\beta", lastSeq: 2 })],
  projects: [
    { id: "alpha", name: "Alpha", sessionCount: 2 },
    { id: "beta", name: "Beta", sessionCount: 1 },
  ],
  turns: new Map([["tracecap:a1", [{ turnId: "t1", index: 0, prompt: "hi", stepCount: 3 }]]]),
  filters: DEFAULT_FILTERS,
  now: NOW,
  mode: "grouped",
  groupSort: "recent",
  collapsedProjects: new Set(),
  expandedSessions: new Set(),
  ...over,
});

describe("flattenTree", () => {
  it("merges sinks into one row and derives the primary sink", () => {
    const row = flattenTree(base()).rows.find((r) => r.kind === "session");
    expect(row?.kind === "session" && row.sinkSession).toBe("tracecap:a2");
  });

  it("groups Project ▸ Conversation with live sessions first", () => {
    expect(flattenTree(base()).rows.map((r) => r.key)).toEqual(["p:alpha", "s:tracecap:a2", "s:tracecap:a1", "p:beta", "s:tracecap:b1"]);
  });

  it("alpha sort orders projects by name", () => {
    const rows = flattenTree(base({ groupSort: "alpha", collapsedProjects: new Set(["alpha", "beta"]) })).rows;
    expect(rows.map((r) => r.key)).toEqual(["p:alpha", "p:beta"]);
  });

  it("expanding a conversation shows its turns one level deeper", () => {
    const rows = flattenTree(base({ expandedSessions: new Set(["tracecap:a1"]) })).rows;
    const turn = rows.find((r) => r.kind === "turn");
    expect(turn).toMatchObject({ key: "t:tracecap:a1:t1", level: 3 });
  });

  it("linear mode lists conversations at level 1", () => {
    const rows = flattenTree(base({ mode: "linear" })).rows;
    expect(rows.every((r) => r.kind === "session" && r.level === 1)).toBe(true);
  });

  it("applies every list filter and reports hiding N", () => {
    expect(flattenTree(base({ filters: { ...DEFAULT_FILTERS, liveOnly: true } })).hidden).toBe(2);
    expect(flattenTree(base({ filters: { ...DEFAULT_FILTERS, hideNoise: true } })).hidden).toBe(1);
    expect(flattenTree(base({ filters: { ...DEFAULT_FILTERS, search: "beta" } })).hidden).toBe(2);
    expect(flattenTree(base({ filters: { ...DEFAULT_FILTERS, sink: "legacy" } })).hidden).toBe(0);
    expect(flattenTree(base({ filters: { ...DEFAULT_FILTERS, lastActive: "1h" } })).hidden).toBe(1);
  });

  it("NEGATIVE: filters that match nothing yield zero rows and hide all", () => {
    const r = flattenTree(base({ filters: { ...DEFAULT_FILTERS, search: "zzz-no-match" } }));
    expect(r).toEqual({ rows: [], hidden: 3 });
  });
});
