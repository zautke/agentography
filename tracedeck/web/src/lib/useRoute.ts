import { useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router";
import { buildPath, parseRoute, type RouteState } from "./route";

const HOME: RouteState = { page: "home", project: null, sinkSession: null, turn: null, step: null, lens: "transcript", tab: null };

/** Current URL state plus `go(patch)`, which merges a patch into it. */
export function useRoute(): { route: RouteState; redirect: string | null; go: (patch: Partial<RouteState>, replace?: boolean) => void } {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const parsed = useMemo(() => parseRoute(pathname, search), [pathname, search]);
  const route = parsed.ok ? parsed.state : HOME;
  const go = useCallback(
    (patch: Partial<RouteState>, replace = false) => {
      void navigate(buildPath({ ...route, ...patch }), { replace });
    },
    [navigate, route],
  );
  return { route, redirect: parsed.ok ? null : parsed.redirect, go };
}

/** Keyboard targets the active lens and the sidebar register (W7). */
export interface LensNav {
  step: (delta: 1 | -1) => void;
  turn: (delta: 1 | -1) => void;
  edge: (which: "first" | "last") => void;
  fold: (open: boolean) => void;
}

let lensNav: LensNav | null = null;
let sessionOrder: (() => Array<{ project: string; sinkSession: string }>) | null = null;

export function registerLensNav(nav: LensNav): () => void {
  lensNav = nav;
  return () => {
    if (lensNav === nav) lensNav = null;
  };
}
export const getLensNav = (): LensNav | null => lensNav;

export function registerSessionOrder(fn: () => Array<{ project: string; sinkSession: string }>): () => void {
  sessionOrder = fn;
  return () => {
    if (sessionOrder === fn) sessionOrder = null;
  };
}
export const getSessionOrder = (): Array<{ project: string; sinkSession: string }> => sessionOrder?.() ?? [];
