import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SessionKey } from "../../lib/sessionKey";
import type { FollowState } from "../../stores/sessionStore";
import { getSessionActions, useSessionState } from "../../stores/hooks";
import { buildLaneItems } from "../../lib/laneItems";
import { edgeTarget, laneIndexOf, laneSelection, laneTurnStarts, stepTarget, turnTarget } from "../../lib/lensNav";
import { registerLensNav } from "../../lib/useRoute";
import { Lane } from "../shared/Lane";

/** Main lane — renders only `spawn_depth: 0` events, full width (ux-plan.md
 *  (a)). Every `Task` invocation folds to a subagent card; opening one is
 *  handled by the parent page (SessionPage), which owns the AgentLanes
 *  slide-over stack. Registers the lane's keyboard targets (W7): j/k and
 *  g/G move the selection, J/K jump between UserPromptSubmit rows, → opens
 *  a selected subagent card and ← closes the top subagent panel. */
export function EventLane({
  sessionKey,
  onOpenTask,
  onCloseTask,
}: {
  sessionKey: SessionKey;
  onOpenTask: (toolUseId: string) => void;
  onCloseTask?: () => void;
}) {
  const allEvents = useSessionState(sessionKey, (s) => s.events);
  const follow = useSessionState(sessionKey, (s) => s.follow);
  const newSinceCount = useSessionState(sessionKey, (s) => s.newSinceCount);
  const scrubSeq = useSessionState(sessionKey, (s) => s.scrubSeq);
  const selected = useSessionState(sessionKey, (s) => s.selected);

  const mainEvents = useMemo(() => allEvents.filter((e) => e.agent.depth === 0), [allEvents]);
  const items = useMemo(() => buildLaneItems(mainEvents), [mainEvents]);

  const onSelectSeq = useCallback((seq: number) => getSessionActions(sessionKey).select({ kind: "event", seq }), [sessionKey]);
  const onSelectToolUseId = useCallback(
    (toolUseId: string) => getSessionActions(sessionKey).select({ kind: "toolcall", toolUseId }),
    [sessionKey],
  );
  const onSetFollow = useCallback((next: FollowState) => getSessionActions(sessionKey).setFollow(next), [sessionKey]);
  const onJumpToLive = useCallback(() => getSessionActions(sessionKey).jumpToLive(), [sessionKey]);

  const navState = useRef({ items, selected });
  useEffect(() => {
    navState.current = { items, selected };
  }, [items, selected]);
  useEffect(() => {
    const pick = (idx: number | null) => {
      const item = idx === null ? undefined : navState.current.items[idx];
      if (item) getSessionActions(sessionKey).select(laneSelection(item));
    };
    const current = () => laneIndexOf(navState.current.items, navState.current.selected);
    return registerLensNav({
      step: (d) => pick(stepTarget(navState.current.items.length, current(), d)),
      turn: (d) => pick(turnTarget(laneTurnStarts(navState.current.items), current(), d)),
      edge: (w) => pick(edgeTarget(navState.current.items.length, w)),
      fold: (open) => {
        const item = navState.current.items[current()];
        if (open && item?.kind === "task") onOpenTask(item.toolUseId);
        else if (!open) onCloseTask?.();
      },
    });
  }, [sessionKey, onOpenTask, onCloseTask]);

  return (
    <Lane
      sessionKey={sessionKey}
      events={mainEvents}
      follow={follow}
      newSinceCount={newSinceCount}
      scrubSeq={scrubSeq}
      selected={selected}
      onSelectSeq={onSelectSeq}
      onSelectToolUseId={onSelectToolUseId}
      onOpenTask={onOpenTask}
      onSetFollow={onSetFollow}
      onJumpToLive={onJumpToLive}
    />
  );
}
