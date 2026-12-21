/** URL state for the shell (W2): `/p/:project/s/:sinkSession/t/:turn?step=&lens=&tab=`.
 *  `sinkSession` is the composite `sink:sessionId` key (sessionKey.ts). One
 *  parser for every path, so an unknown or malformed URL has exactly one
 *  outcome: a redirect. */

export const LENSES = ["transcript", "lanes", "timeline", "waterfall"] as const;
export type Lens = (typeof LENSES)[number];

/** Placeholder project segment for URLs that know the session but not its
 *  project yet (old `/session/:key` links). The shell swaps in the real one. */
export const UNKNOWN_PROJECT = "_";

export interface RouteState {
  page: "home" | "grafana" | "project" | "session";
  project: string | null;
  sinkSession: string | null;
  turn: string | null;
  step: string | null;
  lens: Lens;
  tab: string | null;
}

export type ParsedRoute = { ok: true; state: RouteState } | { ok: false; redirect: string };

const EMPTY: RouteState = {
  page: "home",
  project: null,
  sinkSession: null,
  turn: null,
  step: null,
  lens: "transcript",
  tab: null,
};

function isLens(v: string | null): v is Lens {
  return v !== null && (LENSES as readonly string[]).includes(v);
}

export function parseRoute(pathname: string, search = ""): ParsedRoute {
  let segs: string[];
  try {
    segs = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return { ok: false, redirect: "/" };
  }
  const q = new URLSearchParams(search);
  const lensParam = q.get("lens");
  const query = { step: q.get("step"), lens: isLens(lensParam) ? lensParam : "transcript", tab: q.get("tab") } as const;

  if (segs.length === 0) return { ok: true, state: { ...EMPTY, ...query } };
  if (segs.length === 1 && segs[0] === "grafana") return { ok: true, state: { ...EMPTY, page: "grafana" } };
  // Old links: /session/:sessionKey
  if (segs[0] === "session" && segs.length === 2 && segs[1]) {
    return { ok: false, redirect: buildPath({ project: UNKNOWN_PROJECT, sinkSession: segs[1] }) };
  }
  if (segs[0] === "p" && segs[1]) {
    const project = segs[1];
    if (segs.length === 2) return { ok: true, state: { ...EMPTY, ...query, page: "project", project } };
    if (segs[2] === "s" && segs[3] && (segs.length === 4 || (segs.length === 6 && segs[4] === "t" && segs[5]))) {
      return {
        ok: true,
        state: { ...EMPTY, ...query, page: "session", project, sinkSession: segs[3], turn: segs[5] ?? null },
      };
    }
  }
  return { ok: false, redirect: "/" };
}

export function buildPath(s: Partial<RouteState>): string {
  if (s.page === "grafana") return "/grafana";
  if (!s.project) return "/";
  let path = `/p/${encodeURIComponent(s.project)}`;
  if (s.sinkSession) {
    path += `/s/${encodeURIComponent(s.sinkSession)}`;
    if (s.turn) path += `/t/${encodeURIComponent(s.turn)}`;
  }
  const q = new URLSearchParams();
  if (s.sinkSession) {
    if (s.step) q.set("step", s.step);
    if (s.lens && s.lens !== "transcript") q.set("lens", s.lens);
    if (s.tab) q.set("tab", s.tab);
  }
  return q.size ? `${path}?${q}` : path;
}
