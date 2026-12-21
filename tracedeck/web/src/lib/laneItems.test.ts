// W1: the lane virtualizer caches row heights by key, so keys must be unique
// and must not depend on a row's index (a front trim shifts every index).
import { describe, expect, it } from "vitest";
import type { DashEvent } from "../types/dashEvent";
import { buildLaneItems } from "./laneItems";

const marker = (seq: number): DashEvent => ({ kind: "marker", seq, raw: {} }) as unknown as DashEvent;

describe("buildLaneItems keys", () => {
  it("keeps a row's key when older events are trimmed from the front", () => {
    const events = [1, 2, 3, 4].map(marker);
    const before = buildLaneItems(events).map((i) => i.key);
    const after = buildLaneItems(events.slice(2)).map((i) => i.key);
    expect(after).toEqual(before.slice(2));
  });

  it("makes repeated keys unique (seq collision between sinks)", () => {
    const keys = buildLaneItems([marker(7), marker(7), marker(7)]).map((i) => i.key);
    expect(new Set(keys).size).toBe(3);
    expect(keys).toEqual(["m-7", "m-7#1", "m-7#2"]);
  });
});
