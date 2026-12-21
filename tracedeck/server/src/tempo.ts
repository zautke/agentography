// S6: joins each turn to its Tempo trace. In Claude Code a user prompt opens
// one `claude_code.interaction` root span, so a turn's trace is the
// interaction trace of that session that starts in the turn's window.
// Best effort: Tempo unreachable, slow or empty leaves traceId null.
import type { TurnInfo } from "./types.js";

/** Tempo search budget per /turns call. */
const TEMPO_TIMEOUT_MS = 3000;
/** How far an interaction span may start before the prompt's transcript timestamp. */
const SKEW_MS = 5000;

interface TempoTrace {
  traceID?: unknown;
  startTimeUnixNano?: unknown;
}

export async function joinTraceIds(
  tempoUrl: string,
  sessionId: string,
  turns: TurnInfo[],
  fetchFn: typeof fetch = fetch,
): Promise<TurnInfo[]> {
  const starts = turns.map((t) => (t.startTs === null ? NaN : Date.parse(t.startTs)));
  const known = starts.filter((s) => Number.isFinite(s));
  // Only ids that cannot break out of the TraceQL string literal.
  if (known.length === 0 || !/^[\w-]+$/.test(sessionId)) return turns;
  const ends = turns.map((t) => (t.endTs === null ? NaN : Date.parse(t.endTs))).filter((s) => Number.isFinite(s));
  const start = Math.floor(Math.min(...known) / 1000) - 60;
  const end = Math.ceil(Math.max(...known, ...ends) / 1000) + 60;
  const q = `{ name = "claude_code.interaction" && span.session.id = "${sessionId}" }`;
  const url = `${tempoUrl.replace(/\/+$/, "")}/api/search?q=${encodeURIComponent(q)}&start=${start}&end=${end}&limit=${Math.max(turns.length * 2, 20)}`;
  let traces: { id: string; ms: number }[];
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(TEMPO_TIMEOUT_MS) });
    if (!res.ok) return turns;
    const body = (await res.json()) as { traces?: TempoTrace[] };
    traces = (body.traces ?? [])
      .filter((t): t is { traceID: string; startTimeUnixNano: string } => typeof t.traceID === "string" && typeof t.startTimeUnixNano === "string")
      .map((t) => ({ id: t.traceID, ms: Number(BigInt(t.startTimeUnixNano) / 1_000_000n) }))
      .sort((a, b) => a.ms - b.ms);
  } catch {
    return turns;
  }
  const used = new Set<string>();
  return turns.map((t, i) => {
    const from = (starts[i] as number) - SKEW_MS;
    const next = starts.slice(i + 1).find((s) => Number.isFinite(s));
    const to = next === undefined ? Infinity : next - SKEW_MS;
    const hit = Number.isFinite(from) ? traces.find((tr) => !used.has(tr.id) && tr.ms >= from && tr.ms < to) : undefined;
    if (!hit) return t;
    used.add(hit.id);
    return { ...t, traceId: hit.id };
  });
}
