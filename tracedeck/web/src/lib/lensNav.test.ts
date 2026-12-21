import { describe, expect, it, vi } from "vitest";
import type { DashEvent, ToolCallPair } from "../types/dashEvent";
import { buildLaneItems } from "./laneItems";
import { keyAction, runLensAction, type KeyInput, type LensNavTarget } from "./keymap";
import { edgeTarget, laneIndexOf, laneSelection, laneTurnStarts, stepTarget, turnTarget, waterfallOrder, waterfallTurnStarts } from "./lensNav";

const key = (k: string, inEditable = false): KeyInput => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, inEditable });
const mockNav = (): LensNavTarget => ({ step: vi.fn(), turn: vi.fn(), edge: vi.fn(), fold: vi.fn() });

/** Negative for every lens: PASS = no nav call at all and "not handled". */
function expectFieldKeysIgnored(): void {
  const nav = mockNav();
  for (const k of ["j", "k", "J", "K", "g", "G", "ArrowLeft", "ArrowRight"]) {
    expect(runLensAction(keyAction(key(k, true)), nav)).toBe(false);
  }
  expect(nav.step).not.toHaveBeenCalled();
  expect(nav.turn).not.toHaveBeenCalled();
  expect(nav.edge).not.toHaveBeenCalled();
  expect(nav.fold).not.toHaveBeenCalled();
}

describe("shared index math", () => {
  it("step starts at the ends when nothing is selected and clamps", () => {
    expect(stepTarget(3, -1, 1)).toBe(0);
    expect(stepTarget(3, -1, -1)).toBe(2);
    expect(stepTarget(3, 2, 1)).toBe(2);
    expect(stepTarget(0, -1, 1)).toBeNull();
  });
  it("turn jumps between turn starts", () => {
    expect(turnTarget([0, 4, 9], 5, 1)).toBe(9);
    expect(turnTarget([0, 4, 9], 5, -1)).toBe(0);
    expect(turnTarget([0, 4, 9], -1, 1)).toBe(0);
    expect(turnTarget([], 3, 1)).toBeNull();
  });
  it("edges", () => {
    expect([edgeTarget(5, "first"), edgeTarget(5, "last"), edgeTarget(0, "last")]).toEqual([0, 4, null]);
  });
  it("dispatches each lens key to the registered lens", () => {
    const nav = mockNav();
    for (const k of ["j", "k", "J", "K", "g", "G", "ArrowLeft", "ArrowRight"]) runLensAction(keyAction(key(k)), nav);
    expect(nav.step).toHaveBeenNthCalledWith(1, 1);
    expect(nav.step).toHaveBeenNthCalledWith(2, -1);
    expect(nav.turn).toHaveBeenNthCalledWith(1, 1);
    expect(nav.turn).toHaveBeenNthCalledWith(2, -1);
    expect(nav.edge).toHaveBeenNthCalledWith(1, "first");
    expect(nav.edge).toHaveBeenNthCalledWith(2, "last");
    expect(nav.fold).toHaveBeenNthCalledWith(1, false);
    expect(nav.fold).toHaveBeenNthCalledWith(2, true);
  });
});

const hook = (seq: number, event: string, extra: Partial<DashEvent> = {}): DashEvent =>
  ({ kind: "hook", seq, event, toolName: null, ts: `2026-12-21T10:00:${String(seq).padStart(2, "0")}Z`, agent: { id: null, depth: 0, parentToolUseId: null }, raw: {}, ...extra }) as unknown as DashEvent;

describe("Lanes lens", () => {
  const items = buildLaneItems([
    hook(1, "UserPromptSubmit"),
    hook(2, "PreToolUse", { toolName: "Bash", raw: { tool_use_id: "tu1" } }),
    hook(3, "PreToolUse", { toolName: "Task", raw: { tool_use_id: "task1" } }),
    hook(4, "UserPromptSubmit"),
    hook(5, "Stop"),
  ]);

  it("j/k map items onto the shared selection the Inspector reads", () => {
    expect(laneSelection(items[1]!)).toEqual({ kind: "toolcall", toolUseId: "tu1" });
    expect(laneSelection(items[0]!)).toEqual({ kind: "event", seq: 1 });
    const cur = laneIndexOf(items, { kind: "toolcall", toolUseId: "tu1" });
    expect(cur).toBe(1);
    expect(laneSelection(items[stepTarget(items.length, cur, 1)!]!)).toEqual({ kind: "toolcall", toolUseId: "task1" });
  });

  it("J/K jump between UserPromptSubmit rows; g/G reach the ends", () => {
    expect(laneTurnStarts(items)).toEqual([0, 3]);
    expect(turnTarget(laneTurnStarts(items), 1, 1)).toBe(3);
    expect(laneSelection(items[edgeTarget(items.length, "last")!]!)).toEqual({ kind: "event", seq: 5 });
  });

  it("→ folds open only a subagent card", () => {
    expect(items.map((i) => i.kind === "task")).toEqual([false, false, true, false, false]);
  });

  it("NEGATIVE: a key typed in a field does nothing", expectFieldKeysIgnored);
});

const pair = (id: string, ts: string, seq: number): ToolCallPair =>
  ({ toolUseId: id, toolName: "Bash", pre: { ts, seq }, post: null, status: "running", durationMs: null }) as unknown as ToolCallPair;

describe("Waterfall lens", () => {
  const order = waterfallOrder([pair("c", "2026-12-21T10:00:30Z", 3), pair("a", "2026-12-21T10:00:00Z", 1), pair("b", "2026-12-21T10:00:10Z", 2)]);

  it("j/k and g/G walk bars in wall-clock order", () => {
    expect(order.map((p) => p.toolUseId)).toEqual(["a", "b", "c"]);
    expect(order[stepTarget(order.length, 0, 1)!]!.toolUseId).toBe("b");
    expect(order[edgeTarget(order.length, "last")!]!.toolUseId).toBe("c");
  });

  it("J/K jump to the first bar of each turn", () => {
    const starts = waterfallTurnStarts(order, ["2026-12-21T09:59:00Z", "2026-12-21T10:00:20Z", null]);
    expect(starts).toEqual([0, 2]);
    expect(turnTarget(starts, 0, 1)).toBe(2);
  });

  it("NEGATIVE: a key typed in a field does nothing", expectFieldKeysIgnored);
});

describe("Timeline lens", () => {
  const turns = ["t1", "t2", "t3"];

  it("j/k and J/K move the selected turn; g/G reach the ends", () => {
    expect(turns[stepTarget(turns.length, -1, 1)!]).toBe("t1");
    expect(turns[stepTarget(turns.length, 1, 1)!]).toBe("t3");
    expect(turns[edgeTarget(turns.length, "first")!]).toBe("t1");
  });

  it("NEGATIVE: a key typed in a field does nothing", expectFieldKeysIgnored);
});

describe("Transcript lens", () => {
  it("NEGATIVE: a key typed in a field does nothing", expectFieldKeysIgnored);
});
