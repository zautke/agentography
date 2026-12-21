import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useSessionListState } from "../../stores/hooks";
import { useNav } from "../../stores/navStore";
import { makeSessionKey } from "../../lib/sessionKey";
import { projectIdOf, projectNameOf } from "../../lib/sessionFilters";
import { sessionLabel } from "../../lib/tree";
import { useRoute } from "../../lib/useRoute";
import type { RouteState } from "../../lib/route";

interface MenuItem {
  id: string;
  label: string;
  patch: Partial<RouteState>;
}

/** Top bar: Projects ▸ Project ▸ Conversation ▸ Turn, where each crumb opens
 *  a keyboard-operable menu of its siblings (W4). */
export function Breadcrumbs() {
  const { route, go } = useRoute();
  const bySessionKey = useSessionListState((s) => s.bySessionKey);
  const projects = useNav((s) => s.projects);
  const turns = useNav((s) => (route.sinkSession ? s.turns.get(route.sinkSession) : undefined));

  const sessions = useMemo(() => [...bySessionKey.values()].sort((a, b) => (b.lastTs ?? "").localeCompare(a.lastTs ?? "")), [bySessionKey]);
  const session = route.sinkSession ? bySessionKey.get(route.sinkSession) : undefined;

  const projectItems = useMemo<MenuItem[]>(() => {
    const seen = new Map<string, string>();
    for (const p of projects) seen.set(p.id, p.name);
    for (const s of sessions) if (!seen.has(projectIdOf(s))) seen.set(projectIdOf(s), projectNameOf(s.cwd));
    return [...seen].map(([id, name]) => ({ id, label: name, patch: { page: "project", project: id, sinkSession: null, turn: null, step: null } }));
  }, [projects, sessions]);

  const sessionItems = useMemo<MenuItem[]>(
    () =>
      sessions
        .filter((s) => projectIdOf(s) === route.project)
        .map((s) => {
          const key = makeSessionKey(s.sink, s.sessionId);
          return { id: key, label: sessionLabel(s), patch: { page: "session", sinkSession: key, turn: null, step: null } };
        }),
    [sessions, route.project],
  );

  const turnItems = useMemo<MenuItem[]>(
    () => (turns ?? []).map((t) => ({ id: t.turnId, label: `${t.index + 1}. ${t.prompt?.trim() || "(no prompt)"}`, patch: { turn: t.turnId, step: null } })),
    [turns],
  );

  const projectName = projectItems.find((p) => p.id === route.project)?.label ?? route.project;
  const turn = turns?.find((t) => t.turnId === route.turn);

  return (
    <nav aria-label="Breadcrumb" className="flex h-9 shrink-0 items-center gap-1 border-b border-[var(--color-border-primary)] bg-[var(--color-bg-primary)] px-3 text-[12px]">
      <Crumb label="Projects" items={projectItems} current={route.project} onPick={(p) => go(p)} onActivate={() => go({ page: "home", project: null })} />
      {route.project && (
        <>
          <Sep />
          <Crumb label={projectName ?? "project"} items={projectItems} current={route.project} onPick={(p) => go(p)} onActivate={() => go({ page: "project", sinkSession: null, turn: null, step: null })} />
        </>
      )}
      {route.sinkSession && (
        <>
          <Sep />
          <Crumb
            label={session ? sessionLabel(session) : route.sinkSession}
            items={sessionItems}
            current={route.sinkSession}
            onPick={(p) => go(p)}
            onActivate={() => go({ turn: null, step: null })}
          />
        </>
      )}
      {route.sinkSession && turnItems.length > 0 && (
        <>
          <Sep />
          <Crumb label={turn ? `Turn ${turn.index + 1}` : "Turns"} items={turnItems} current={route.turn} onPick={(p) => go(p)} />
        </>
      )}
      {session?.gitBranch && <span className="ml-auto truncate font-mono text-[11px] text-[var(--color-text-tertiary)]">{session.gitBranch}</span>}
    </nav>
  );
}

function Sep() {
  return <span className="text-[var(--color-text-tertiary)]">▸</span>;
}

function Crumb({
  label,
  items,
  current,
  onPick,
  onActivate,
}: {
  label: string;
  items: MenuItem[];
  current: string | null;
  onPick: (patch: Partial<RouteState>) => void;
  onActivate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.focus();
  }, [open, active]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!listRef.current?.parentElement?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  function openMenu(): void {
    setActive(Math.max(0, items.findIndex((i) => i.id === current)));
    setOpen(true);
  }

  function onMenuKey(e: KeyboardEvent<HTMLUListElement>): void {
    const last = items.length - 1;
    if (e.key === "ArrowDown") setActive((a) => Math.min(last, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(last);
    else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
      btnRef.current?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      const item = items[active];
      if (item) onPick(item.patch);
      setOpen(false);
      btnRef.current?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <span className="relative flex items-center">
      <button
        type="button"
        onClick={onActivate}
        className="max-w-[260px] truncate rounded-[var(--border-radius-sm)] px-1.5 py-0.5 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-tertiary)] hover:text-[var(--color-text-primary)]"
      >
        {label}
      </button>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: choose a sibling`}
        disabled={items.length === 0}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            openMenu();
          }
        }}
        className="rounded-[var(--border-radius-sm)] px-1 text-[10px] text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-tertiary)] disabled:opacity-40"
      >
        ▾
      </button>
      {open && (
        <ul
          ref={listRef}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className="absolute left-0 top-full z-40 mt-1 max-h-[60vh] w-[360px] overflow-auto rounded-[var(--border-radius-md)] border border-[var(--color-border-primary)] bg-[var(--color-bg-secondary)] py-1 shadow-[var(--shadow-lg)]"
        >
          {items.map((item, i) => (
            <li
              key={item.id}
              role="menuitem"
              data-i={i}
              tabIndex={-1}
              onMouseEnter={() => setActive(i)}
              onClick={() => {
                onPick(item.patch);
                setOpen(false);
              }}
              className={`cursor-pointer truncate px-3 py-1 text-[12px] outline-none ${i === active ? "bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)]"} ${
                item.id === current ? "font-semibold" : ""
              }`}
            >
              {item.label}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
