// DashEvent normalized envelope. Verbatim per
// docs/blackboard/tracedeck/phase-2/contracts/adapter-schema.md §1 — frozen, do not
// add speculative fields.
import { z } from "zod";

/** Subagent lineage. First-class per plan requirement — present on every DashEvent,
 *  root-session events carry depth 0 / id null, not an absent field. */
export const AgentLineage = z.object({
  id: z.string().nullable(),
  depth: z.number().int().min(0),
  parentToolUseId: z.string().nullable(),
});
export type AgentLineage = z.infer<typeof AgentLineage>;

/** Transcript-line identity, only populated for kind:"line". */
export const TranscriptIdx = z.object({
  type: z.string().nullable(),
  uuid: z.string().nullable(),
  parentUuid: z.string().nullable(),
  slug: z.string().nullable(),
  isSidechain: z.boolean().nullable(),
});
export type TranscriptIdx = z.infer<typeof TranscriptIdx>;

/** Provenance breadcrumb into the physical sink file. Distinct from — and never
 *  authoritative over — tracecap's own `.offsets.json`; see sse-protocol.md §4
 *  offset-ownership ruling (ADR-capture-port.md §3). lineNo is populated instead
 *  of offset/len for tracecap tail envelopes, which carry no byte offset. */
export const SourceRef = z.object({
  path: z.string().nullable(),
  offset: z.number().int().nullable(),
  len: z.number().int().nullable(),
  lineNo: z.number().int().nullable(),
});
export type SourceRef = z.infer<typeof SourceRef>;

export const DashEvent = z.object({
  schemaV: z.literal(1),
  sink: z.enum(["tracecap", "legacy"]),
  sessionId: z.string(),
  seq: z.number().int().min(0),
  ts: z.string(),
  kind: z.enum(["hook", "line", "marker"]),
  event: z.string().nullable(),
  toolName: z.string().nullable(),
  cwd: z.string().nullable(),
  permissionMode: z.string().nullable(),
  agent: AgentLineage,
  idx: TranscriptIdx.nullable(),
  source: SourceRef.nullable(),
  raw: z.unknown(),
});
export type DashEvent = z.infer<typeof DashEvent>;

export type Sink = "tracecap" | "legacy";

/** session-list SSE payload / GET /api/sessions REST body, per sse-protocol.md §5-6.
 *  ONE row per sessionId (S5): `sinks` lists every sink holding it, tracecap
 *  first; `sink`/`lastSeq` are the primary (first) sink's, kept for existing
 *  clients. seq is per sink, so a client pins each sink with `lastSeqs[sink]`
 *  (SSE ids are `sink:sessionId:seq`). */
export interface SessionInfo {
  sink: Sink;
  sinks: Sink[];
  sessionId: string;
  /** live: written within TRACEDECK_IDLE_AFTER_MS; idle: older; ended: deleted. */
  status: "live" | "idle" | "ended";
  lastSeq: number;
  lastSeqs: Partial<Record<Sink, number>>;
  cwd: string | null;
  startedAt: string | null;
  lastTs: string | null;
  agentKind: string | null;
  /** ai-title record, else the first user prompt; at most 120 chars. */
  title: string | null;
  slug: string | null;
  gitBranch: string | null;
  /** ProjectInfo.id of the session's first cwd. */
  projectId: string | null;
  /** events: events.jsonl records (primary sink). turns/steps/agents come from
   *  the transcript index and are null until it has been built for the
   *  session (first /turns or /facsimile read). */
  counts: { turns: number | null; steps: number | null; agents: number | null; events: number };
}

/** GET /api/projects (S1). id: normalized git root, `.worktrees/*` folded in. */
export interface ProjectInfo {
  id: string;
  name: string;
  root: string;
  sessionCount: number;
  lastTs: string | null;
}

/** GET /api/sessions/:id/turns (S2). One turn = one user prompt. */
export interface TurnInfo {
  turnId: string;
  index: number;
  /** First 500 chars. */
  prompt: string;
  startTs: string | null;
  endTs: string | null;
  stepCount: number;
  traceId: string | null;
}

/** GET /api/sessions/:id/facsimile (S3) record; `raw` is the verbatim transcript line. */
export interface FacsimileRecord {
  uuid: string | null;
  parentUuid: string | null;
  logicalParentUuid?: string;
  turnId: string | null;
  ts: string | null;
  role: "user" | "assistant" | "system" | "meta";
  isSidechain: boolean;
  agentId: string | null;
  type: string;
  raw: Record<string, unknown>;
}

export interface FacsimilePage {
  records: FacsimileRecord[];
  nextCursor: string | null;
  /** Records in the session's transcript; null until the background index of
   *  the current source files completes. Pages never wait for it. */
  total: number | null;
}

/** SSE `facsimile` event data: new transcript lines of a watched session. */
export interface FacsimileAppend {
  sinkSessionId: string;
  records: FacsimileRecord[];
}
