import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EventLane } from "../components/EventLane/EventLane";
import { AgentLanes } from "../components/AgentLanes/AgentLanes";
import { Inspector } from "../components/Inspector/Inspector";
import { StepInspector } from "../components/Inspector/StepInspector";
import { MarkerTimeline } from "../components/MarkerTimeline/MarkerTimeline";
import { ActivityStrip } from "../components/ActivityStrip/ActivityStrip";
import { Waterfall } from "../components/Waterfall/Waterfall";
import { Transcript } from "../components/Transcript/Transcript";
import { useScopedSessionStream } from "../lib/sessionStream";
import { USE_MOCK } from "../lib/bootstrap";
import { buildBlocks, resolveBlock, type Block } from "../lib/facsimile";
import { LENSES, UNKNOWN_PROJECT, type Lens } from "../lib/route";
import { projectIdOf } from "../lib/sessionFilters";
import { parseSessionKey } from "../lib/sessionKey";
import { registerLensNav, useRoute } from "../lib/useRoute";
import { edgeTarget, stepTarget } from "../lib/lensNav";
import { formatDuration } from "../lib/time";
import type { TurnInfo } from "../lib/api";
import { useSessionListState } from "../stores/hooks";
import { useNav } from "../stores/navStore";

/** `/p/:project/s/:sinkSession[/t/:turn]` — lenses Transcript (default),
 *  Lanes, Timeline and Waterfall over one session, with the Inspector on the
 *  right (W6). Lens, turn, step and Inspector tab all live in the URL. */
export function SessionPage({ sessionKey }: { sessionKey: string }) {
  const { route, go } = useRoute();
  const valid = useMemo(() => {
    try {
      parseSessionKey(sessionKey);
      return true;
    } catch {
      return false;
    }
  }, [sessionKey]);

  const summary = useSessionListState((s) => s.bySessionKey.get(sessionKey));
  const live = summary?.status === "live";

  // Old /session/:key links land with an unknown project: fill it in.
  useEffect(() => {
    if (route.project === UNKNOWN_PROJECT && summary) go({ project: projectIdOf(summary) }, true);
  }, [route.project, summary, go]);

  // AgentLanes slide-over stack (one entry per nested Task card opened).
  const [agentStack, setAgentStack] = useState<string[]>([]);
  const onOpenTask = useCallback((toolUseId: string) => {
    setAgentStack((stack) => (stack[stack.length - 1] === toolUseId ? stack : [...stack, toolUseId]));
  }, []);
  const onBackAgent = useCallback(() => setAgentStack((stack) => stack.slice(0, -1)), []);
  const onCloseAgent = useCallback(() => setAgentStack([]), []);

  useScopedSessionStream(sessionKey, valid && !USE_MOCK);

  const [showMeta, setShowMeta] = useState(false);
  const records = useNav((s) => s.facsimile.get(sessionKey)?.records);
  const blocks = useMemo(() => buildBlocks(records ?? [], { showMeta, nestSidechains: true }), [records, showMeta]);
  const selectedBlock = useMemo(() => resolveBlock(blocks, route.step, showMeta), [blocks, route.step, showMeta]);
  const onSelectBlock = useCallback((b: Block) => go({ step: b.key, turn: b.turnId ?? route.turn }, true), [go, route.turn]);
  const onTab = useCallback((tab: string) => go({ tab }, true), [go]);

  if (!valid) {
    return <div className="p-6 text-[13px] text-[var(--color-text-tertiary)]">Invalid session.</div>;
  }
  const lens = route.lens;
  const topAgentToolUseId = agentStack[agentStack.length - 1] ?? null;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-9 shrink-0 items-center gap-3 border-b border-[var(--color-border-primary)] bg-[var(--color-bg-secondary)] px-4">
        <span className="truncate font-mono text-[11px] text-[var(--color-text-tertiary)]">{sessionKey}</span>
        <div role="tablist" aria-label="Lens" className="ml-auto flex shrink-0 overflow-hidden rounded-[var(--border-radius-md)] border border-[var(--color-border-primary)]">
          {LENSES.map((l) => (
            <LensButton key={l} active={lens === l} onClick={() => go({ lens: l })}>
              {l}
            </LensButton>
          ))}
        </div>
      </header>

      {lens !== "transcript" && (
        <>
          <MarkerTimeline sessionKey={sessionKey} />
          <ActivityStrip sessionKey={sessionKey} />
        </>
      )}

      <div className="flex min-h-0 flex-1">
        {/* relative: the subagent overlay covers the lens only, never the Inspector */}
        <div className="relative min-w-0 flex-1 border-r border-[var(--color-border-primary)]">
          <LensBody
            lens={lens}
            sessionKey={sessionKey}
            blocks={blocks}
            live={live}
            turn={route.turn}
            step={route.step}
            showMeta={showMeta}
            onShowMeta={setShowMeta}
            onSelectBlock={onSelectBlock}
            onOpenTask={onOpenTask}
            onPickTurn={(turn) => go({ turn, step: null, lens: "transcript" })}
            onSelectTurn={(turn) => go({ turn, step: null }, true)}
            onCloseTask={onBackAgent}
          />
          {topAgentToolUseId && lens !== "transcript" && (
            <AgentLanes
              sessionKey={sessionKey}
              toolUseId={topAgentToolUseId}
              hasParent={agentStack.length > 1}
              onBack={onBackAgent}
              onClose={onCloseAgent}
              onOpenTask={onOpenTask}
            />
          )}
        </div>
        <div className="w-[380px] shrink-0">
          {lens === "transcript" ? (
            <StepInspector sessionKey={sessionKey} block={selectedBlock} tab={route.tab} onTab={onTab} />
          ) : (
            <Inspector sessionKey={sessionKey} onOpenTask={onOpenTask} tab={route.tab} onTab={onTab} />
          )}
        </div>
      </div>
    </div>
  );
}

function LensBody(props: {
  lens: Lens;
  sessionKey: string;
  blocks: Block[];
  live: boolean;
  turn: string | null;
  step: string | null;
  showMeta: boolean;
  onShowMeta: (v: boolean) => void;
  onSelectBlock: (b: Block) => void;
  onOpenTask: (toolUseId: string) => void;
  onPickTurn: (turnId: string) => void;
  onSelectTurn: (turnId: string) => void;
  onCloseTask: () => void;
}) {
  switch (props.lens) {
    case "transcript":
      return (
        <Transcript
          sessionKey={props.sessionKey}
          blocks={props.blocks}
          live={props.live}
          turn={props.turn}
          step={props.step}
          showMeta={props.showMeta}
          onShowMeta={props.onShowMeta}
          onSelect={props.onSelectBlock}
        />
      );
    case "lanes":
      return <EventLane sessionKey={props.sessionKey} onOpenTask={props.onOpenTask} onCloseTask={props.onCloseTask} />;
    case "timeline":
      return <TurnTimeline sessionKey={props.sessionKey} current={props.turn} onPick={props.onPickTurn} onSelect={props.onSelectTurn} />;
    case "waterfall":
      return <Waterfall sessionKey={props.sessionKey} />;
  }
}

const EMPTY_TURNS: TurnInfo[] = [];

/** Timeline lens: one bar per turn on a shared time axis; click opens the
 *  turn in the Transcript. The marker and activity strips sit above it. */
function TurnTimeline({
  sessionKey,
  current,
  onPick,
  onSelect,
}: {
  sessionKey: string;
  current: string | null;
  onPick: (turnId: string) => void;
  onSelect: (turnId: string) => void;
}) {
  const turns = useNav((s) => s.turns.get(sessionKey) ?? EMPTY_TURNS);
  // Keyboard targets (W7): the items are turns, so j/k and J/K both move the
  // selected turn (/t/:turn) and g/G go to the first/last; no folding here.
  const navState = useRef({ turns, current });
  useEffect(() => {
    navState.current = { turns, current };
  }, [turns, current]);
  useEffect(() => {
    const idx = () => navState.current.turns.findIndex((t) => t.turnId === navState.current.current);
    const pick = (i: number | null) => {
      const t = i === null ? undefined : navState.current.turns[i];
      if (!t) return;
      onSelect(t.turnId);
      document.getElementById(`tl-${t.turnId}`)?.scrollIntoView({ block: "nearest" });
    };
    const move = (d: 1 | -1) => pick(stepTarget(navState.current.turns.length, idx(), d));
    return registerLensNav({ step: move, turn: move, edge: (w) => pick(edgeTarget(navState.current.turns.length, w)), fold: () => {} });
  }, [onSelect]);
  const span = useMemo(() => {
    const ts = turns.flatMap((t) => [t.startTs, t.endTs]).filter((v): v is string => Boolean(v)).map((v) => Date.parse(v));
    return ts.length ? { min: Math.min(...ts), max: Math.max(...ts) } : null;
  }, [turns]);
  if (turns.length === 0 || !span) return <div className="p-6 text-center text-[13px] text-[var(--color-text-tertiary)]">No turn index for this conversation yet.</div>;
  const width = Math.max(1, span.max - span.min);
  return (
    <div className="h-full overflow-auto p-3">
      {turns.map((t) => {
        const start = t.startTs ? Date.parse(t.startTs) : span.min;
        const end = t.endTs ? Date.parse(t.endTs) : span.max;
        return (
          <button
            key={t.turnId}
            id={`tl-${t.turnId}`}
            type="button"
            onClick={() => onPick(t.turnId)}
            className={`flex w-full items-center gap-2 rounded-[var(--border-radius-sm)] px-1 py-0.5 text-left text-[11px] hover:bg-[var(--color-bg-tertiary)] ${t.turnId === current ? "bg-[var(--color-bg-tertiary)]" : ""}`}
          >
            <span className="w-8 shrink-0 font-mono text-[var(--color-text-tertiary)]">{t.index + 1}</span>
            <span className="w-56 shrink-0 truncate text-[var(--color-text-secondary)]">{t.prompt?.trim() || "(no prompt)"}</span>
            <span className="relative h-3 flex-1">
              <span
                className="absolute top-0 h-3 rounded-[var(--border-radius-sm)] bg-[var(--color-accent-primary)]/60"
                style={{ left: `${((start - span.min) / width) * 100}%`, width: `max(2px, ${((end - start) / width) * 100}%)` }}
              />
            </span>
            <span className="w-16 shrink-0 text-right font-mono text-[var(--color-text-tertiary)]">{formatDuration(end - start)}</span>
          </button>
        );
      })}
    </div>
  );
}

function LensButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`px-3 py-1 text-[12px] font-medium capitalize ${
        active ? "bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]" : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
      }`}
    >
      {children}
    </button>
  );
}
