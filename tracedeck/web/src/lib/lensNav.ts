import type { ToolCallPair } from "../types/dashEvent";
import type { Selection } from "../stores/sessionStore";
import type { LaneItem } from "./laneItems";

/** Pure index math behind the per-lens keyboard targets (W7): j/k step,
 *  J/K turn, g/G edges. Every lens maps its own items onto an index list. */

/** Next index for j/k. With nothing selected, forward starts at the first
 *  item and backward at the last. Null when the list is empty. */
export function stepTarget(count: number, current: number, delta: 1 | -1): number | null {
  if (count === 0) return null;
  if (current < 0) return delta > 0 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, current + delta));
}

/** Next index for J/K: `starts` are the (ascending) first indices of turns. */
export function turnTarget(starts: readonly number[], current: number, delta: 1 | -1): number | null {
  if (starts.length === 0) return null;
  let pos = -1;
  for (let i = 0; i < starts.length; i++) if ((starts[i] ?? Infinity) <= current) pos = i;
  return starts[Math.min(starts.length - 1, Math.max(0, pos + delta))] ?? null;
}

export function edgeTarget(count: number, which: "first" | "last"): number | null {
  if (count === 0) return null;
  return which === "first" ? 0 : count - 1;
}

// --- Lanes -----------------------------------------------------------------

export function laneSelection(item: LaneItem): Selection {
  return item.kind === "tool" || item.kind === "task" ? { kind: "toolcall", toolUseId: item.toolUseId } : { kind: "event", seq: item.seq };
}

export function laneIndexOf(items: readonly LaneItem[], selected: Selection): number {
  if (!selected) return -1;
  return items.findIndex((it) =>
    selected.kind === "toolcall" ? (it.kind === "tool" || it.kind === "task") && it.toolUseId === selected.toolUseId : it.seq === selected.seq,
  );
}

/** A turn starts at each UserPromptSubmit hook row. */
export function laneTurnStarts(items: readonly LaneItem[]): number[] {
  const out: number[] = [];
  items.forEach((it, i) => {
    if (it.kind === "system" && it.evt.event === "UserPromptSubmit") out.push(i);
  });
  return out;
}

// --- Waterfall ---------------------------------------------------------------

/** Bars in wall-clock order (start time, then seq). */
export function waterfallOrder(pairs: Iterable<ToolCallPair>): ToolCallPair[] {
  return [...pairs].sort((a, b) => Date.parse(a.pre.ts) - Date.parse(b.pre.ts) || a.pre.seq - b.pre.seq);
}

/** First bar at or after each turn's start time. */
export function waterfallTurnStarts(order: readonly ToolCallPair[], turnStartTs: readonly (string | null | undefined)[]): number[] {
  const out = new Set<number>();
  for (const ts of turnStartTs) {
    if (!ts) continue;
    const t = Date.parse(ts);
    const idx = order.findIndex((p) => Date.parse(p.pre.ts) >= t);
    if (idx >= 0) out.add(idx);
  }
  return [...out].sort((a, b) => a - b);
}
