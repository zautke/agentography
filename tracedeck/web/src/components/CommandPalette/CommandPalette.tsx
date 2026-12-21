import { useEffect, useMemo, useRef, useState } from "react";
import { useSessionListState } from "../../stores/hooks";
import { useNav } from "../../stores/navStore";
import { makeSessionKey } from "../../lib/sessionKey";
import { projectIdOf, projectNameOf } from "../../lib/sessionFilters";
import { sessionLabel } from "../../lib/tree";
import { useRoute } from "../../lib/useRoute";
import { LENSES, type RouteState } from "../../lib/route";

interface Command {
  id: string;
  group: string;
  label: string;
  patch: Partial<RouteState>;
}

const MAX_SHOWN = 60;

/** Ctrl+K palette (W4): jump to any project, conversation, turn or lens. */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const { route, go } = useRoute();
  const bySessionKey = useSessionListState((s) => s.bySessionKey);
  const projects = useNav((s) => s.projects);
  const turns = useNav((s) => (route.sinkSession ? s.turns.get(route.sinkSession) : undefined));
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  const commands = useMemo<Command[]>(() => {
    const out: Command[] = [{ id: "home", group: "Go", label: "Home", patch: { page: "home", project: null } }, { id: "grafana", group: "Go", label: "Grafana", patch: { page: "grafana" } }];
    if (route.sinkSession) for (const lens of LENSES) out.push({ id: `lens-${lens}`, group: "Lens", label: lens, patch: { lens } });
    for (const t of turns ?? []) out.push({ id: `turn-${t.turnId}`, group: "Turn", label: `${t.index + 1}. ${t.prompt?.trim() || "(no prompt)"}`, patch: { turn: t.turnId, step: null } });
    const names = new Map(projects.map((p) => [p.id, p.name]));
    const sessions = [...bySessionKey.values()].sort((a, b) => (b.lastTs ?? "").localeCompare(a.lastTs ?? ""));
    for (const s of sessions) if (!names.has(projectIdOf(s))) names.set(projectIdOf(s), projectNameOf(s.cwd));
    for (const [id, name] of names) out.push({ id: `p-${id}`, group: "Project", label: name, patch: { page: "project", project: id, sinkSession: null, turn: null, step: null } });
    for (const s of sessions) {
      const key = makeSessionKey(s.sink, s.sessionId);
      out.push({ id: `s-${key}`, group: "Conversation", label: `${sessionLabel(s)} · ${names.get(projectIdOf(s)) ?? ""} · ${s.sessionId}`, patch: { page: "session", project: projectIdOf(s), sinkSession: key, turn: null, step: null } });
    }
    return out;
  }, [route.sinkSession, turns, projects, bySessionKey]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? commands.filter((c) => `${c.group} ${c.label}`.toLowerCase().includes(q)) : commands).slice(0, MAX_SHOWN);
  }, [commands, query]);
  const current = Math.min(active, Math.max(0, matches.length - 1));

  function run(c: Command | undefined): void {
    if (!c) return;
    go(c.patch);
    onClose();
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Command palette" className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--color-surface-overlay)] pt-[12vh]" onMouseDown={onClose}>
      <div className="w-[560px] overflow-hidden rounded-[var(--border-radius-lg)] border border-[var(--color-border-primary)] bg-[var(--color-bg-secondary)] shadow-[var(--shadow-lg)]" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          value={query}
          aria-label="Command"
          aria-controls="td-palette-list"
          aria-activedescendant={matches[current] ? `pal-${matches[current].id}` : undefined}
          placeholder="Jump to project, conversation, turn, lens…"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setActive(Math.min(matches.length - 1, current + 1));
            else if (e.key === "ArrowUp") setActive(Math.max(0, current - 1));
            else if (e.key === "Enter") run(matches[current]);
            else if (e.key === "Escape") onClose();
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
          className="w-full border-b border-[var(--color-border-primary)] bg-transparent px-4 py-3 text-[14px] text-[var(--color-text-primary)] outline-none placeholder:text-[var(--color-text-tertiary)]"
        />
        <ul id="td-palette-list" role="listbox" className="max-h-[50vh] overflow-auto py-1">
          {matches.length === 0 && <li className="px-4 py-2 text-[12px] text-[var(--color-text-tertiary)]">no match</li>}
          {matches.map((c, i) => (
            <li
              key={c.id}
              id={`pal-${c.id}`}
              role="option"
              aria-selected={i === current}
              onMouseEnter={() => setActive(i)}
              onClick={() => run(c)}
              className={`flex cursor-pointer gap-3 px-4 py-1.5 text-[12px] ${i === current ? "bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)]"}`}
            >
              <span className="w-24 shrink-0 text-[10px] uppercase tracking-[var(--letter-spacing-wide)] text-[var(--color-text-tertiary)]">{c.group}</span>
              <span className="truncate">{c.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
