import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate } from "react-router";
import { bootstrapDataSource, USE_MOCK } from "./lib/bootstrap";
import { fetchSessionSummaries } from "./lib/sessionsApi";
import { isEditableTarget, keyAction, KEY_HELP } from "./lib/keymap";
import { getLensNav, getSessionOrder, useRoute } from "./lib/useRoute";
import { sessionListStore } from "./stores/sessionListStore";
import { loadProjects } from "./stores/navStore";
import { SessionList } from "./components/SessionList/SessionList";
import { SessionPage } from "./routes/SessionPage";
import { GrafanaPage } from "./routes/GrafanaPage";
import { ConnectionBadge } from "./components/shared/ConnectionBadge";
import { Sidebar } from "./components/Sidebar/Sidebar";
import { Breadcrumbs } from "./components/Breadcrumbs/Breadcrumbs";
import { CommandPalette } from "./components/CommandPalette/CommandPalette";

const POLL_INTERVAL_MS = 4000;

/** Session metadata for the sidebar, table and breadcrumbs: polls the REST
 *  companion rather than holding the /api/stream firehose open (QG1). */
function useSessionPolling(): void {
  useEffect(() => {
    if (USE_MOCK) return;
    let cancelled = false;
    let timer: number | undefined;
    function poll(): void {
      void fetchSessionSummaries()
        .then((sessions) => {
          if (cancelled) return;
          sessionListStore.getState().setSessions(1, sessions);
          sessionListStore.getState().setConnectionStatus("live");
        })
        .catch(() => {
          if (!cancelled) sessionListStore.getState().setConnectionStatus("error");
        })
        .finally(() => {
          if (!cancelled) timer = window.setTimeout(poll, POLL_INTERVAL_MS);
        });
    }
    poll();
    void loadProjects();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);
}

export default function App() {
  const { route, redirect, go } = useRoute();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    void bootstrapDataSource().then((close) => {
      if (cancelled) {
        close();
        return;
      }
      cleanup = close;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);
  useSessionPolling();

  // Keyboard map (W7).
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      const action = keyAction({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, inEditable: isEditableTarget(e.target) });
      if (!action) return;
      const nav = getLensNav();
      switch (action) {
        case "palette":
          setPalette((p) => !p);
          break;
        case "help":
          setHelp((h) => !h);
          break;
        case "search": {
          const inputs = document.querySelectorAll<HTMLInputElement>("[data-td-search]");
          inputs[inputs.length - 1]?.focus();
          break;
        }
        case "up":
          if (isEditableTarget(e.target) && e.target instanceof HTMLInputElement) e.target.blur();
          else if (help) setHelp(false);
          else if (route.step) go({ step: null }, true);
          else if (route.turn) go({ turn: null });
          else if (route.sinkSession) go({ page: "project", sinkSession: null, tab: null });
          else if (route.project) go({ page: "home", project: null });
          break;
        case "session-next":
        case "session-prev": {
          const order = getSessionOrder();
          if (order.length === 0) return;
          const i = order.findIndex((o) => o.sinkSession === route.sinkSession);
          const next = order[Math.min(order.length - 1, Math.max(0, i + (action === "session-next" ? 1 : -1)))];
          if (next) go({ page: "session", project: next.project, sinkSession: next.sinkSession, turn: null, step: null });
          break;
        }
        case "step-next":
        case "step-prev":
          if (!nav) return;
          nav.step(action === "step-next" ? 1 : -1);
          break;
        case "turn-next":
        case "turn-prev":
          if (!nav) return;
          nav.turn(action === "turn-next" ? 1 : -1);
          break;
        case "first":
        case "last":
          if (!nav) return;
          nav.edge(action);
          break;
        case "fold":
        case "unfold":
          if (!nav) return;
          nav.fold(action === "unfold");
          break;
      }
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [route, go, help]);

  if (redirect) return <Navigate to={redirect} replace />;

  let main: ReactNode;
  if (route.page === "grafana") main = <GrafanaPage />;
  else if (route.page === "session" && route.sinkSession) main = <SessionPage key={route.sinkSession} sessionKey={route.sinkSession} />;
  else main = <SessionList projectId={route.page === "project" ? route.project : null} />;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-6 border-b border-[var(--color-border-primary)] bg-[var(--color-bg-secondary)] px-5">
        <Link to="/" className="font-mono text-[13px] font-semibold tracking-[var(--letter-spacing-wide)] text-[var(--color-text-primary)]">
          tracedeck
        </Link>
        <nav className="flex items-center gap-4 text-[13px]">
          <NavItem to="/" active={route.page !== "grafana"}>
            Sessions
          </NavItem>
          <NavItem to="/grafana" active={route.page === "grafana"}>
            Grafana
          </NavItem>
        </nav>
        <button type="button" onClick={() => setPalette(true)} className="ml-auto rounded-[var(--border-radius-sm)] border border-[var(--color-border-primary)] px-2 py-0.5 text-[11px] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]">
          Ctrl+K
        </button>
        <button type="button" aria-label="Keyboard shortcuts" onClick={() => setHelp(true)} className="text-[12px] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]">
          ?
        </button>
        <ConnectionBadge />
      </header>
      {route.page !== "grafana" && <Breadcrumbs />}
      <div className="flex min-h-0 flex-1">
        {route.page !== "grafana" && <Sidebar />}
        <main className="min-w-0 flex-1">{main}</main>
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      {help && <HelpOverlay onClose={() => setHelp(false)} />}
    </div>
  );
}

function NavItem({ to, active, children }: { to: string; active: boolean; children: ReactNode }) {
  return (
    <Link to={to} className={active ? "text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"}>
      {children}
    </Link>
  );
}

function HelpOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-surface-overlay)]" onClick={onClose}>
      <div className="w-[420px] rounded-[var(--border-radius-lg)] border border-[var(--color-border-primary)] bg-[var(--color-bg-secondary)] p-5 shadow-[var(--shadow-lg)]" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-3 text-[14px] font-semibold">Keyboard shortcuts</h2>
        <table className="w-full text-[12px]">
          <tbody>
            {KEY_HELP.map(([keys, what]) => (
              <tr key={keys}>
                <td className="py-1 pr-4 font-mono text-[var(--color-accent-primary)]">{keys}</td>
                <td className="py-1 text-[var(--color-text-secondary)]">{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-[11px] text-[var(--color-text-tertiary)]">In the sidebar tree: ↑/↓ move, →/← expand or collapse, Enter opens.</p>
      </div>
    </div>
  );
}
