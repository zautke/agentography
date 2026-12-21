import type { SessionSummary } from "../types/dashEvent";
import type { ProjectInfo, TurnInfo } from "./api";
import { makeSessionKey } from "./sessionKey";
import { filterMatch, projectIdOf, projectNameOf, type Filters, type GroupSort, type ViewMode } from "./sessionFilters";

/** Flattens Project ▸ Conversation ▸ Turn into the visible rows of the
 *  sidebar's virtualized ARIA tree (W3). Pure, so the filters and the
 *  expand state are testable without a DOM. */

export type TreeRow =
  | { kind: "project"; key: string; level: 1; id: string; name: string; expanded: boolean; sessions: number; live: number; latest: string | null }
  | { kind: "session"; key: string; level: 1 | 2; projectId: string; sinkSession: string; session: SessionSummary; expanded: boolean }
  | { kind: "turn"; key: string; level: 2 | 3; projectId: string; sinkSession: string; turn: TurnInfo };

export interface TreeInput {
  sessions: SessionSummary[];
  projects: ProjectInfo[];
  turns: ReadonlyMap<string, TurnInfo[]>;
  filters: Filters;
  now: number;
  mode: ViewMode;
  groupSort: GroupSort;
  collapsedProjects: ReadonlySet<string>;
  expandedSessions: ReadonlySet<string>;
}

export function sessionLabel(s: SessionSummary): string {
  return s.title ?? s.slug ?? s.sessionId.slice(0, 8);
}

function bySessionRecency(a: SessionSummary, b: SessionSummary): number {
  if ((a.status === "live") !== (b.status === "live")) return a.status === "live" ? -1 : 1;
  return (b.lastTs ?? "").localeCompare(a.lastTs ?? "");
}

export function flattenTree(input: TreeInput): { rows: TreeRow[]; hidden: number } {
  const visible = input.sessions.filter((s) => filterMatch(s, input.filters, input.now)).sort(bySessionRecency);
  const rows: TreeRow[] = [];

  const pushSession = (s: SessionSummary, level: 1 | 2): void => {
    const projectId = projectIdOf(s);
    const sinkSession = makeSessionKey(s.sink, s.sessionId);
    const expanded = input.expandedSessions.has(sinkSession);
    rows.push({ kind: "session", key: `s:${sinkSession}`, level, projectId, sinkSession, session: s, expanded });
    if (!expanded) return;
    for (const turn of input.turns.get(sinkSession) ?? []) {
      rows.push({ kind: "turn", key: `t:${sinkSession}:${turn.turnId}`, level: level === 1 ? 2 : 3, projectId, sinkSession, turn });
    }
  };

  if (input.mode === "linear") {
    for (const s of visible) pushSession(s, 1);
  } else {
    const names = new Map(input.projects.map((p) => [p.id, p.name]));
    const groups = new Map<string, SessionSummary[]>();
    for (const s of visible) {
      const id = projectIdOf(s);
      const list = groups.get(id);
      if (list) list.push(s);
      else groups.set(id, [s]);
    }
    const list = [...groups].map(([id, sessions]) => ({
      id,
      name: names.get(id) ?? projectNameOf(sessions[0]?.cwd ?? null),
      sessions,
      live: sessions.filter((s) => s.status === "live").length,
      latest: sessions.reduce<string | null>((m, s) => (s.lastTs && (!m || s.lastTs > m) ? s.lastTs : m), null),
    }));
    if (input.groupSort === "alpha") list.sort((a, b) => a.name.localeCompare(b.name));
    else list.sort((a, b) => b.live - a.live || (b.latest ?? "").localeCompare(a.latest ?? ""));
    for (const g of list) {
      const expanded = !input.collapsedProjects.has(g.id);
      rows.push({ kind: "project", key: `p:${g.id}`, level: 1, id: g.id, name: g.name, expanded, sessions: g.sessions.length, live: g.live, latest: g.latest });
      if (expanded) for (const s of g.sessions) pushSession(s, 2);
    }
  }
  return { rows, hidden: input.sessions.length - visible.length };
}
