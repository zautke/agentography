import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useSessionListState } from "../../stores/hooks";
import { loadTurns, useNav } from "../../stores/navStore";
import { DEFAULT_FILTERS, NOISE_SEQ_THRESHOLD, sinksOf, type Filters, type GroupSort, type ViewMode } from "../../lib/sessionFilters";
import { flattenTree, sessionLabel, type TreeRow } from "../../lib/tree";
import { registerSessionOrder, useRoute } from "../../lib/useRoute";
import { relativeTime } from "../../lib/time";
import { FilterButton, FilterCycle, ModeToggle } from "../SessionList/SessionList";
import { Badge } from "../shared/Badge";
import { StatusDot } from "../shared/StatusDot";

const ROW_HEIGHT = 28;
const PREFS_KEY = "tracedeck.sidebar.prefs.v1";

interface Prefs {
  mode: ViewMode;
  groupSort: GroupSort;
  filters: Filters;
  collapsed: string[];
}

function loadPrefs(): Prefs {
  const fallback: Prefs = { mode: "grouped", groupSort: "recent", filters: DEFAULT_FILTERS, collapsed: [] };
  try {
    const parsed = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "null") as Partial<Prefs> | null;
    if (!parsed) return fallback;
    return { ...fallback, ...parsed, filters: { ...DEFAULT_FILTERS, ...(parsed.filters ?? {}), search: "" } };
  } catch {
    return fallback;
  }
}

/** Left sidebar: virtualized ARIA tree Project ▸ Conversation ▸ Turn (W3),
 *  with every session-list filter (R4). */
export function Sidebar() {
  const bySessionKey = useSessionListState((s) => s.bySessionKey);
  const projects = useNav((s) => s.projects);
  const turns = useNav((s) => s.turns);
  const { route, go } = useRoute();

  const [initial] = useState(loadPrefs);
  const [mode, setMode] = useState(initial.mode);
  const [groupSort, setGroupSort] = useState(initial.groupSort);
  const [filters, setFilters] = useState(initial.filters);
  const [collapsedProjects, setCollapsed] = useState(() => new Set(initial.collapsed));
  const [expandedSessions, setExpanded] = useState<Set<string>>(() => new Set());
  const [now, setNow] = useState(() => Date.now());
  const [focusKey, setFocusKey] = useState<string | null>(null);

  useEffect(() => {
    try {
      const prefs: Prefs = { mode, groupSort, filters: { ...filters, search: "" }, collapsed: [...collapsedProjects] };
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* prefs just don't persist */
    }
  }, [mode, groupSort, filters, collapsedProjects]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  // The open conversation is always expanded so its turns are visible.
  const active = route.sinkSession;
  if (active && !expandedSessions.has(active)) setExpanded(new Set(expandedSessions).add(active));
  useEffect(() => {
    if (active) void loadTurns(active);
  }, [active]);

  const sessions = useMemo(() => Array.from(bySessionKey.values()), [bySessionKey]);
  const agentKinds = useMemo(() => [...new Set(sessions.map((s) => s.agentKind ?? "unknown"))].sort(), [sessions]);
  const { rows, hidden } = useMemo(
    () => flattenTree({ sessions, projects, turns, filters, now, mode, groupSort, collapsedProjects, expandedSessions }),
    [sessions, projects, turns, filters, now, mode, groupSort, collapsedProjects, expandedSessions],
  );

  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  useEffect(
    () =>
      registerSessionOrder(() =>
        rowsRef.current.flatMap((r) => (r.kind === "session" ? [{ project: r.projectId, sinkSession: r.sinkSession }] : [])),
      ),
    [],
  );

  const toggle = useCallback((row: TreeRow, open?: boolean) => {
    if (row.kind === "project") {
      setCollapsed((prev) => {
        const next = new Set(prev);
        const shouldOpen = open ?? next.has(row.id);
        if (shouldOpen) next.delete(row.id);
        else next.add(row.id);
        return next;
      });
    } else if (row.kind === "session") {
      const shouldOpen = open ?? !row.expanded;
      if (shouldOpen) void loadTurns(row.sinkSession);
      setExpanded((prev) => {
        const next = new Set(prev);
        if (shouldOpen) next.add(row.sinkSession);
        else next.delete(row.sinkSession);
        return next;
      });
    }
  }, []);

  const activate = useCallback(
    (row: TreeRow) => {
      if (row.kind === "project") go({ page: "project", project: row.id, sinkSession: null, turn: null, step: null });
      else if (row.kind === "session") go({ page: "session", project: row.projectId, sinkSession: row.sinkSession, turn: null, step: null });
      else go({ page: "session", project: row.projectId, sinkSession: row.sinkSession, turn: row.turn.turnId, step: null });
    },
    [go],
  );

  const parentRef = useRef<HTMLDivElement>(null);
  const getItemKey = useCallback((i: number) => rows[i]?.key ?? i, [rows]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    getItemKey,
    overscan: 10,
  });

  const selectedKey = route.turn && route.sinkSession ? `t:${route.sinkSession}:${route.turn}` : route.sinkSession ? `s:${route.sinkSession}` : route.project ? `p:${route.project}` : null;
  const focusIndex = Math.max(0, rows.findIndex((r) => r.key === (focusKey ?? selectedKey)));

  function moveFocus(index: number): void {
    const row = rows[Math.min(rows.length - 1, Math.max(0, index))];
    if (!row) return;
    setFocusKey(row.key);
    virtualizer.scrollToIndex(rows.indexOf(row));
    window.requestAnimationFrame(() => parentRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(row.key)}"]`)?.focus());
  }

  function onTreeKey(e: KeyboardEvent<HTMLDivElement>): void {
    const row = rows[focusIndex];
    if (!row) return;
    const level = row.level;
    switch (e.key) {
      case "ArrowDown":
        moveFocus(focusIndex + 1);
        break;
      case "ArrowUp":
        moveFocus(focusIndex - 1);
        break;
      case "Home":
        moveFocus(0);
        break;
      case "End":
        moveFocus(rows.length - 1);
        break;
      case "ArrowRight":
        if (row.kind !== "turn" && !row.expanded) toggle(row, true);
        else moveFocus(focusIndex + 1);
        break;
      case "ArrowLeft":
        if (row.kind !== "turn" && row.expanded) toggle(row, false);
        else {
          for (let i = focusIndex - 1; i >= 0; i--) {
            if ((rows[i]?.level ?? 0) < level) {
              moveFocus(i);
              break;
            }
          }
        }
        break;
      case "Enter":
      case " ":
        activate(row);
        break;
      case "Escape":
        (e.target as HTMLElement).blur();
        return; // let the global map go up a level
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <aside className="flex h-full w-[300px] shrink-0 flex-col border-r border-[var(--color-border-primary)] bg-[var(--color-bg-secondary)]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-[var(--color-border-primary)] px-2 py-2">
        <ModeToggle<ViewMode> value={mode} options={["grouped", "linear"]} onChange={setMode} />
        {mode === "grouped" && <ModeToggle<GroupSort> value={groupSort} options={["recent", "alpha"]} onChange={setGroupSort} />}
        <FilterCycle label="sink" value={filters.sink} options={["all", "tracecap", "legacy"]} onChange={(sink) => setFilters((f) => ({ ...f, sink }))} />
        <FilterButton active={filters.liveOnly} title="Show live sessions only" onClick={() => setFilters((f) => ({ ...f, liveOnly: !f.liveOnly }))}>
          live
        </FilterButton>
        {agentKinds.length > 1 && (
          <FilterCycle
            label="agent"
            value={filters.agentKind ?? "all"}
            options={["all", ...agentKinds]}
            onChange={(v) => setFilters((f) => ({ ...f, agentKind: v === "all" ? null : v }))}
          />
        )}
        <FilterCycle label="started" value={filters.started} options={["all", "today", "7d"]} onChange={(started) => setFilters((f) => ({ ...f, started }))} />
        <FilterCycle label="active" value={filters.lastActive} options={["all", "1h", "24h"]} onChange={(lastActive) => setFilters((f) => ({ ...f, lastActive }))} />
        <FilterButton
          active={filters.hideNoise}
          title={`Hide sessions with fewer than ${NOISE_SEQ_THRESHOLD} events`}
          onClick={() => setFilters((f) => ({ ...f, hideNoise: !f.hideNoise }))}
        >
          no-noise
        </FilterButton>
        <input
          data-td-search
          type="search"
          aria-label="Search conversations"
          placeholder="search  ( / )"
          value={filters.search}
          onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
          className="w-full rounded-[var(--border-radius-sm)] border border-[var(--color-border-primary)] bg-[var(--color-bg-primary)] px-2 py-1 text-xs text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-accent-primary)]"
        />
        {(hidden > 0 || filters.search !== "") && (
          <span className="flex items-center gap-2 text-[11px] text-[var(--color-text-tertiary)]">
            hiding {hidden}
            <button type="button" onClick={() => setFilters(DEFAULT_FILTERS)} className="text-[var(--color-accent-primary)] hover:underline">
              clear
            </button>
          </span>
        )}
      </div>
      <div
        ref={parentRef}
        role="tree"
        aria-label="Projects, conversations and turns"
        onKeyDown={onTreeKey}
        className="min-h-0 flex-1 overflow-auto py-1"
      >
        {rows.length === 0 && <div className="px-3 py-4 text-[12px] text-[var(--color-text-tertiary)]">no conversations match filters</div>}
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index];
            if (!row) return null;
            return (
              <div
                key={row.key}
                data-key={row.key}
                role="treeitem"
                aria-level={row.level}
                aria-expanded={row.kind === "turn" ? undefined : row.expanded}
                aria-selected={row.key === selectedKey}
                tabIndex={v.index === focusIndex ? 0 : -1}
                onFocus={() => setFocusKey(row.key)}
                onClick={() => activate(row)}
                style={{ position: "absolute", top: 0, left: 0, width: "100%", height: ROW_HEIGHT, transform: `translateY(${v.start}px)`, paddingLeft: 6 + (row.level - 1) * 14 }}
                className={`flex cursor-pointer items-center gap-1.5 pr-2 text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--color-border-focus)] ${
                  row.key === selectedKey ? "bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-tertiary)]"
                }`}
              >
                {row.kind !== "turn" ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-hidden
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle(row);
                    }}
                    className="w-3 shrink-0 text-[var(--color-text-tertiary)]"
                  >
                    {row.expanded ? "▾" : "▸"}
                  </button>
                ) : (
                  <span className="w-3 shrink-0 font-mono text-[10px] text-[var(--color-text-tertiary)]">{row.turn.index + 1}</span>
                )}
                <TreeRowBody row={row} now={now} />
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

function TreeRowBody({ row, now }: { row: TreeRow; now: number }) {
  if (row.kind === "project") {
    return (
      <>
        <span className="min-w-0 flex-1 truncate font-medium text-[var(--color-text-primary)]">{row.name}</span>
        {row.live > 0 && <span className="text-[10px] text-[var(--color-accent-primary)]">{row.live} live</span>}
        <span className="font-mono text-[10px] text-[var(--color-text-tertiary)]">{row.sessions}</span>
      </>
    );
  }
  if (row.kind === "session") {
    const s = row.session;
    return (
      <>
        <StatusDot status={s.status === "live" ? "running" : "skipped"} pulse={s.status === "live"} />
        <span className="min-w-0 flex-1 truncate" title={`${s.sessionId}${s.gitBranch ? ` · ${s.gitBranch}` : ""}`}>
          {sessionLabel(s)}
        </span>
        {sinksOf(s).map((k) => (
          <Badge key={k} tone={k === "tracecap" ? "accent" : "neutral"}>
            {k === "tracecap" ? "tc" : "lg"}
          </Badge>
        ))}
        <span className="shrink-0 font-mono text-[10px] text-[var(--color-text-tertiary)]">{relativeTime(s.lastTs, now)}</span>
      </>
    );
  }
  return (
    <>
      <span className="min-w-0 flex-1 truncate" title={row.turn.prompt ?? ""}>
        {row.turn.prompt?.trim() || "(no prompt)"}
      </span>
      <span className="shrink-0 font-mono text-[10px] text-[var(--color-text-tertiary)]">{row.turn.stepCount}</span>
    </>
  );
}
