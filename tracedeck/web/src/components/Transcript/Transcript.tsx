import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Block } from "../../lib/facsimile";
import { resolveBlock, topKeyOf, turnNavKey, turnStarts } from "../../lib/facsimile";
import type { SessionKey } from "../../lib/sessionKey";
import { ensureFacsimile, useNav } from "../../stores/navStore";
import { registerLensNav } from "../../lib/useRoute";
import { BlockView } from "./BlockView";

const ESTIMATE = 60;
const FOLLOW_THRESHOLD_PX = 48;

/** Expanded by default: file diffs and failed tool calls. */
function defaultOpen(b: Block): boolean {
  return b.kind === "tool" && (b.name === "Edit" || b.name === "MultiEdit" || b.name === "Write" || b.result?.isError === true);
}

/** Transcript lens (W5): the whole conversation as a sequential facsimile,
 *  virtualized with stable keys, following live appends. */
export function Transcript({
  sessionKey,
  blocks,
  live,
  turn,
  step,
  showMeta,
  onShowMeta,
  onSelect,
}: {
  sessionKey: SessionKey;
  blocks: Block[];
  live: boolean;
  turn: string | null;
  step: string | null;
  showMeta: boolean;
  onShowMeta: (v: boolean) => void;
  onSelect: (block: Block) => void;
}) {
  const fax = useNav((s) => s.facsimile.get(sessionKey));
  useEffect(() => {
    void ensureFacsimile(sessionKey);
  }, [sessionKey]);

  const [toggled, setToggled] = useState<Set<string>>(() => new Set());
  const [follow, setFollow] = useState(() => live && !turn && !step);
  const starts = useMemo(() => turnStarts(blocks), [blocks]);
  const turnIds = useMemo(() => [...starts.keys()], [starts]);

  // "N new" counts turns that arrived while paused.
  const turnsAtPause = useRef(0);
  const newTurns = follow ? 0 : Math.max(0, turnIds.length - turnsAtPause.current);

  const parentRef = useRef<HTMLDivElement>(null);
  const getItemKey = useCallback((i: number) => blocks[i]?.key ?? i, [blocks]);
  const virtualizer = useVirtualizer({
    count: blocks.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ESTIMATE,
    getItemKey,
    anchorTo: "end",
    followOnAppend: follow,
    scrollEndThreshold: FOLLOW_THRESHOLD_PX,
    overscan: 8,
  });

  const indexOfKey = useCallback((key: string | null) => (key ? blocks.findIndex((b) => b.key === key) : -1), [blocks]);
  // A nested (sidechain) step counts as its top-level sidechain block.
  const stepIndex = indexOfKey(step ? topKeyOf(step) : null);

  // Selecting a turn scrolls to it, unless the selected step already sits in it.
  const lastNav = useRef<string | null>(null);
  useEffect(() => {
    const nav = turnNavKey(turn, step);
    if (nav === lastNav.current) return;
    const idx = turn ? starts.get(turn) : undefined;
    if (turn && idx === undefined) return; // not loaded yet: retried when blocks grow
    lastNav.current = nav;
    if (idx === undefined || blocks[stepIndex]?.turnId === turn) return;
    setFollow(false);
    virtualizer.scrollToIndex(idx, { align: "start" });
  }, [turn, step, starts, blocks, stepIndex, virtualizer]);

  const lastStep = useRef<string | null>(null);
  useEffect(() => {
    if (!step || step === lastStep.current || stepIndex < 0) return;
    lastStep.current = step;
    virtualizer.scrollToIndex(stepIndex, { align: "auto" });
  }, [step, stepIndex, virtualizer]);

  const jumpToLive = useCallback(() => {
    setFollow(true);
    if (blocks.length) virtualizer.scrollToIndex(blocks.length - 1, { align: "end" });
  }, [blocks.length, virtualizer]);

  const onScroll = useCallback(() => {
    const el = parentRef.current;
    if (!el) return;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_THRESHOLD_PX;
    if (!atEnd && follow) {
      turnsAtPause.current = turnIds.length;
      setFollow(false);
    } else if (atEnd && !follow && live) setFollow(true);
  }, [follow, live, turnIds.length]);

  const onToggle = useCallback((key: string) => {
    setToggled((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const onSelectKey = useCallback(
    (key: string) => {
      const b = resolveBlock(blocks, key, showMeta);
      if (b) onSelect(b);
    },
    [blocks, onSelect, showMeta],
  );

  // Keyboard targets (W7).
  const navState = useRef({ blocks, stepIndex, turnIds, starts, toggled });
  navState.current = { blocks, stepIndex, turnIds, starts, toggled };
  useEffect(
    () =>
      registerLensNav({
        step: (d) => {
          const { blocks: bs, stepIndex: si } = navState.current;
          const b = bs[Math.min(bs.length - 1, Math.max(0, si < 0 ? 0 : si + d))];
          if (b) onSelect(b);
        },
        turn: (d) => {
          const { blocks: bs, stepIndex: si, turnIds: ids, starts: st } = navState.current;
          const cur = bs[si]?.turnId ?? null;
          const pos = cur ? ids.indexOf(cur) : -1;
          const target = ids[Math.min(ids.length - 1, Math.max(0, pos + d))];
          const idx = target ? st.get(target) : undefined;
          const b = idx === undefined ? undefined : bs[idx];
          if (b) onSelect(b);
        },
        edge: (which) => {
          const bs = navState.current.blocks;
          const b = which === "first" ? bs[0] : bs[bs.length - 1];
          if (b) onSelect(b);
        },
        fold: (openIt) => {
          const { blocks: bs, stepIndex: si, toggled: tg } = navState.current;
          const b = bs[si];
          if (!b) return;
          const isOpen = tg.has(b.key) !== defaultOpen(b);
          if (isOpen !== openIt) onToggle(b.key);
        },
      }),
    [onSelect, onToggle],
  );

  const total = fax?.total ?? null;
  const loaded = fax?.records.length ?? 0;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-3 border-b border-[var(--color-border-secondary)] px-3 text-[11px] text-[var(--color-text-tertiary)]">
        <span className="font-mono">
          {loaded}
          {total !== null ? ` / ${total}` : ""} records · {turnIds.length} turns
        </span>
        {fax?.loading && <span>loading…</span>}
        {fax?.error && (
          <span className="flex items-center gap-2 text-[var(--color-data-failed)]">
            {fax.error}
            <button
              type="button"
              onClick={() => void ensureFacsimile(sessionKey)}
              className="rounded-[var(--border-radius-sm)] border border-[var(--color-border-primary)] px-2 py-0.5 text-[var(--color-accent-primary)] hover:bg-[var(--color-bg-tertiary)]"
            >
              Retry
            </button>
          </span>
        )}
        <label className="ml-auto flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" checked={showMeta} onChange={(e) => onShowMeta(e.target.checked)} />
          show meta records
        </label>
      </div>
      <div ref={parentRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto" aria-label="Transcript">
        {blocks.length === 0 && !fax?.loading && (
          <div className="p-6 text-center text-[13px] text-[var(--color-text-tertiary)]">{fax?.error ? "Transcript unavailable." : "No transcript records yet."}</div>
        )}
        <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
          {virtualizer.getVirtualItems().map((v) => {
            const b = blocks[v.index];
            if (!b) return null;
            return (
              <div key={b.key} data-index={v.index} ref={virtualizer.measureElement} style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${v.start}px)` }}>
                <BlockView
                  block={b}
                  selected={b.key === step}
                  selectedKey={b.kind === "sidechain" && step && topKeyOf(step) === b.key ? step : null}
                  open={toggled.has(b.key) !== defaultOpen(b)}
                  showMeta={showMeta}
                  onSelect={onSelectKey}
                  onToggle={onToggle}
                />
              </div>
            );
          })}
        </div>
      </div>
      {!follow && live && (
        <button
          type="button"
          onClick={jumpToLive}
          className="absolute bottom-3 right-3 rounded-[var(--border-radius-full)] border border-[var(--color-accent-primary)]/50 bg-[var(--color-bg-tertiary)] px-3 py-1.5 text-[12px] font-medium text-[var(--color-accent-primary)] shadow-[var(--shadow-md)] hover:bg-[var(--color-bg-secondary)]"
        >
          ● {newTurns > 0 ? `${newTurns} new turn${newTurns === 1 ? "" : "s"} — ` : ""}Jump to live
        </button>
      )}
    </div>
  );
}
