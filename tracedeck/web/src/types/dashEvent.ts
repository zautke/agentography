import { z } from "zod";

/**
 * Normalized wire types for tracedeck, mirrored verbatim from
 * docs/blackboard/tracedeck/phase-2/contracts/adapter-schema.md §1.
 * Do not add fields here speculatively — every field must trace back to
 * that document (or a dated correction to it).
 */

/** Subagent lineage. First-class on every DashEvent; root-session events
 *  carry depth 0 / id null, not an absent field. */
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

/** Provenance breadcrumb into the physical sink file. */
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
  seq: z.number().int(),
  ts: z.string(),
  kind: z.enum(["hook", "line", "marker"]), // stream plane deleted (consolidation)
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

const Sink = z.enum(["tracecap", "legacy"]);

/** `session-list` SSE payload, sse-protocol.md §5, plus the consolidation
 *  fields (one row per sessionId, D3): `sinks` lists every sink that holds
 *  the session; `sink` stays the primary one the per-session routes use. */
export const SessionSummary = z
  .object({
    sink: Sink.optional(),
    sessionId: z.string(),
    status: z.enum(["live", "idle", "ended"]),
    lastSeq: z.number().int(),
    cwd: z.string().nullable(),
    startedAt: z.string().nullable(),
    // nullish+default: tolerate an older server during the deploy window
    lastTs: z.string().nullish().default(null),
    agentKind: z.string().nullish().default(null),
    title: z.string().nullish(),
    slug: z.string().nullish(),
    gitBranch: z.string().nullish(),
    projectId: z.string().nullish(),
    sinks: z.array(Sink).optional(),
    counts: z
      .object({ turns: z.number().nullable(), steps: z.number().nullable(), agents: z.number().nullable(), events: z.number() })
      .nullish(),
  })
  .transform((s) => ({ ...s, sink: s.sink ?? s.sinks?.[0] ?? "tracecap" }));
export type SessionSummary = z.infer<typeof SessionSummary>;

export const SessionListPayload = z.object({
  protocolV: z.literal(1),
  sessions: z.array(SessionSummary),
});
export type SessionListPayload = z.infer<typeof SessionListPayload>;

export const ManifestPointerPayload = z.object({
  sink: z.enum(["tracecap", "legacy"]),
  sessionId: z.string(),
  seq: z.number().int(),
});
export type ManifestPointerPayload = z.infer<typeof ManifestPointerPayload>;

/** A joined PreToolUse/PostToolUse pair, keyed by tool_use_id, derived
 *  client-side per adapter-schema.md §3.3 — never a wire type. */
export interface ToolCallPair {
  toolUseId: string;
  toolName: string | null;
  pre: DashEvent;
  post: DashEvent | null;
  status: "running" | "success" | "failed";
  durationMs: number | null;
}

/** A Task-tool invocation rendered as a subagent card in the main lane,
 *  per ux-plan.md (a). Derived, not a wire type. */
export interface TaskCard {
  toolUseId: string;
  agentId: string | null;
  agentType: string | null;
  description: string | null;
  status: "running" | "success" | "failed";
  startedAt: string;
  endedAt: string | null;
  lastAssistantMessage: string | null;
  depth: number;
}
