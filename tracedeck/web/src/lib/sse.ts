import { DashEvent, SessionListPayload } from "../types/dashEvent";
import { sessionListStore } from "../stores/sessionListStore";
import { getOrCreateSessionStore } from "../stores/registry";
import { makeSessionKey } from "./sessionKey";
import { coerceRecord } from "./api";
import { appendLive, reconcileFacsimile } from "../stores/navStore";

export interface SseHandle {
  close: () => void;
}

/** EventSource client for GET /api/stream, per
 *  docs/blackboard/tracedeck/phase-2/contracts/sse-protocol.md.
 *  Parses named events into DashEvents and feeds the per-session stores;
 *  `manifest` is acknowledged but not deep-fetched in V1 (no present
 *  consumer beyond the session-list badge fields already on SessionSummary).
 *
 *  `since` (optional): the `since=` query value (sse-protocol.md §1/§2,
 *  comma-separated `sink:sessionId:seq` cursors) for resuming a stream.
 *  `session` (optional): `sink:sessionId`; the server then limits backlog,
 *  live events and manifest frames to that one session (see
 *  sessionStream.ts), which keeps the URL constant-size however many
 *  sessions the host holds. */
export function connectSse(onFatalError: () => void, since?: string, session?: string): SseHandle {
  const params = new URLSearchParams();
  if (since) params.set("since", since);
  if (session) params.set("session", session);
  const url = params.size ? `/api/stream?${params}` : "/api/stream";
  const es = new EventSource(url);

  // Fires on the first connect and on every automatic reconnect.
  if (session) es.addEventListener("open", () => reconcileFacsimile(session));

  es.addEventListener("session-list", (e) => {
    const msgEvent = e as MessageEvent<string>;
    const parsed = SessionListPayload.safeParse(JSON.parse(msgEvent.data));
    if (!parsed.success) return;
    sessionListStore.getState().setSessions(parsed.data.protocolV, parsed.data.sessions);
    sessionListStore.getState().setConnectionStatus("live");
  });

  const handleEventFrame = (e: Event): void => {
    const msgEvent = e as MessageEvent<string>;
    let json: unknown;
    try {
      json = JSON.parse(msgEvent.data);
    } catch {
      return;
    }
    const parsed = DashEvent.safeParse(json);
    if (!parsed.success) return;
    const evt = parsed.data;
    const key = makeSessionKey(evt.sink, evt.sessionId);
    getOrCreateSessionStore(key).ingest([evt]);
  };
  es.addEventListener("event", handleEventFrame);
  es.addEventListener("marker", handleEventFrame);

  // Live transcript appends for the Transcript lens: { sinkSessionId, records }.
  es.addEventListener("facsimile", (e) => {
    try {
      const data = JSON.parse((e as MessageEvent<string>).data) as { sinkSessionId?: unknown; records?: unknown };
      if (typeof data.sinkSessionId !== "string" || !Array.isArray(data.records)) return;
      appendLive(data.sinkSessionId, data.records.map((r, i) => coerceRecord(r, i)));
    } catch {
      /* malformed frame: ignore, the next page load fills any gap */
    }
  });

  es.onerror = () => {
    if (es.readyState === EventSource.CLOSED) {
      onFatalError();
    }
  };

  return {
    close: () => es.close(),
  };
}
