import type { SessionSummary } from "../types/dashEvent";

/** Session list filters, shared by the home table and the sidebar tree so
 *  both keep the exact same semantics (R4). */

export const NOISE_SEQ_THRESHOLD = 5; // hide one-shot `-p` runs when noise filter on

export type ViewMode = "linear" | "grouped";
export type GroupSort = "recent" | "alpha";

export interface Filters {
  sink: "all" | "tracecap" | "legacy";
  liveOnly: boolean;
  agentKind: string | null; // null = all
  started: "all" | "today" | "7d";
  lastActive: "all" | "1h" | "24h";
  hideNoise: boolean;
  search: string;
}

export const DEFAULT_FILTERS: Filters = {
  sink: "all",
  liveOnly: false,
  agentKind: null,
  started: "all",
  lastActive: "all",
  hideNoise: false,
  search: "",
};

export function projectNameOf(cwd: string | null): string {
  if (!cwd) return "unknown";
  const parts = cwd.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? cwd;
}

/** Project grouping key: the server's projectId, else the cwd leaf name. */
export function projectIdOf(s: SessionSummary): string {
  return s.projectId ?? projectNameOf(s.cwd);
}

export function sinksOf(s: SessionSummary): SessionSummary["sink"][] {
  return s.sinks && s.sinks.length > 0 ? s.sinks : [s.sink];
}

export function filterMatch(s: SessionSummary, f: Filters, now: number): boolean {
  if (f.sink !== "all" && !sinksOf(s).includes(f.sink)) return false;
  if (f.liveOnly && s.status !== "live") return false;
  if (f.agentKind !== null && (s.agentKind ?? "unknown") !== f.agentKind) return false;
  if (f.hideNoise && (s.counts?.events ?? s.lastSeq) < NOISE_SEQ_THRESHOLD) return false;
  if (f.started !== "all") {
    if (!s.startedAt) return false;
    const t = new Date(s.startedAt).getTime();
    if (f.started === "today") {
      const midnight = new Date(now).setHours(0, 0, 0, 0);
      if (t < midnight) return false;
    } else if (now - t > 7 * 86_400_000) return false;
  }
  if (f.lastActive !== "all") {
    if (!s.lastTs) return false;
    const t = new Date(s.lastTs).getTime();
    const win = f.lastActive === "1h" ? 3_600_000 : 86_400_000;
    if (now - t > win) return false;
  }
  if (f.search) {
    const q = f.search.toLowerCase();
    const hay = [projectNameOf(s.cwd), s.sessionId, s.title ?? "", s.slug ?? "", s.gitBranch ?? ""].join("\n").toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}
