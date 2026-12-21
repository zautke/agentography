import { z } from "zod";
import { parseSessionKey, type SessionKey } from "./sessionKey";

/** REST clients for the consolidation contract (server workstream S1-S3). */

export const ProjectInfo = z.object({
  id: z.string(),
  name: z.string(),
  root: z.string().nullish(),
  sessionCount: z.number(),
  lastTs: z.string().nullish(),
});
export type ProjectInfo = z.infer<typeof ProjectInfo>;

export const TurnInfo = z.object({
  turnId: z.string(),
  index: z.number(),
  prompt: z.string().nullish(),
  startTs: z.string().nullish(),
  endTs: z.string().nullish(),
  stepCount: z.number(),
  traceId: z.string().nullish(),
});
export type TurnInfo = z.infer<typeof TurnInfo>;

/** Records stay loosely typed on purpose: a malformed record must still reach
 *  the transcript (rendered raw), never fail the whole page. */
/** Meta lines (e.g. file-history snapshots) carry no uuid; the server sends
 *  null. Such a record keeps its type and role, under a synthetic id that is
 *  unique in this page view (rows key on it). */
let noIdSeq = 0;
export const FacsimileRecord = z
  .object({
    uuid: z
      .string()
      .nullish()
      .transform((u) => u ?? `noid-${++noIdSeq}`),
    parentUuid: z.string().nullish(),
    logicalParentUuid: z.string().nullish(),
    turnId: z.string().nullish(),
    ts: z.string().nullish(),
    role: z.string().nullish(),
    isSidechain: z.boolean().nullish(),
    agentId: z.string().nullish(),
    // Always sent by the server; its absence marks a malformed record.
    type: z.string(),
    raw: z.unknown(),
  })
  .loose();
export type FacsimileRecord = z.infer<typeof FacsimileRecord>;

const FacsimilePage = z.object({
  records: z.array(z.unknown()),
  nextCursor: z.string().nullish(),
  total: z.number().nullish(),
});

const REQUEST_TIMEOUT_MS = 30_000;
/** The first /turns or /facsimile read of a session builds its transcript
 *  index on the server: ~30 s for a 3.7 GB session on the bench, longer over
 *  the production bind mount. Those reads get a wider ceiling. */
const INDEX_READ_TIMEOUT_MS = 180_000;

async function getJson(url: string, signal?: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
  // A hung request must surface as an error, never as "loading…" forever.
  const timeout = AbortSignal.timeout(timeoutMs);
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new HttpError(res.status, `GET ${url} failed: ${res.status}`);
  return res.json();
}

/** A non-2xx response; `status` lets callers treat e.g. 409 apart. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function sessionUrl(key: SessionKey, sub: string, extra?: Record<string, string>): string {
  const { sink, sessionId } = parseSessionKey(key);
  const q = new URLSearchParams({ sink, ...extra });
  return `/api/sessions/${encodeURIComponent(sessionId)}/${sub}?${q}`;
}

export async function fetchProjects(signal?: AbortSignal): Promise<ProjectInfo[]> {
  const parsed = z.object({ projects: z.array(ProjectInfo) }).safeParse(await getJson("/api/projects", signal));
  if (!parsed.success) throw new Error("GET /api/projects: unexpected response shape");
  return parsed.data.projects;
}

export async function fetchTurns(key: SessionKey, signal?: AbortSignal): Promise<TurnInfo[]> {
  const parsed = z.object({ turns: z.array(TurnInfo) }).safeParse(await getJson(sessionUrl(key, "turns"), signal, INDEX_READ_TIMEOUT_MS));
  if (!parsed.success) throw new Error("GET turns: unexpected response shape");
  return parsed.data.turns;
}

let malformedSeq = 0;

/** Coerces one wire record; anything unusable becomes a `type: "malformed"`
 *  record that keeps the original value as `raw`. */
export function coerceRecord(value: unknown, fallbackIndex: number): FacsimileRecord {
  const parsed = FacsimileRecord.safeParse(value);
  if (parsed.success) return parsed.data;
  const uuid =
    value && typeof value === "object" && typeof (value as { uuid?: unknown }).uuid === "string"
      ? (value as { uuid: string }).uuid
      : `malformed-${fallbackIndex}-${++malformedSeq}`; // unique across pages
  return { uuid, type: "malformed", raw: value };
}

export async function fetchFacsimilePage(
  key: SessionKey,
  cursor: string | null,
  limit: number,
  signal?: AbortSignal,
): Promise<{ records: FacsimileRecord[]; nextCursor: string | null; total: number | null }> {
  const extra: Record<string, string> = { limit: String(limit) };
  if (cursor) extra.cursor = cursor;
  const parsed = FacsimilePage.safeParse(await getJson(sessionUrl(key, "facsimile", extra), signal, INDEX_READ_TIMEOUT_MS));
  if (!parsed.success) throw new Error("GET facsimile: unexpected response shape");
  return {
    records: parsed.data.records.map((r, i) => coerceRecord(r, i)),
    nextCursor: parsed.data.nextCursor ?? null,
    total: parsed.data.total ?? null,
  };
}
