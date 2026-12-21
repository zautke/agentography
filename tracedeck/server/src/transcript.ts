// Native transcript reads for the facsimile (S3) and the turn index (S2).
// Source order per session: raw/transcript.jsonl then raw/subagents/*.jsonl
// when the sink copied the transcript; otherwise the transcript lines tracecap
// tailed into events.jsonl (source "tail"), or legacy's rec "line" records.
// Every read is bounded and yielding: one SLICE_BYTES chunk per event-loop
// turn, synchronous reads (see tailer.ts readTailLines for why not async fs).
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { parseJsonLine } from "./adapter.js";
import { MAX_LINE_BYTES } from "./tailer.js";
import type { FacsimileRecord, Sink, TurnInfo } from "./types.js";

const SLICE_BYTES = 1024 * 1024;
const NEWLINE = 0x0a;
const nextTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** One transcript line, unwrapped from its sink envelope. */
export interface TranscriptLine {
  raw: Record<string, unknown>;
  agentId: string | null;
}

export interface TranscriptSource {
  path: string;
  /** Cheap substring test run before JSON.parse; lines without it are skipped. */
  mustContain: string | null;
  /** Main transcript lines run the turn state machine; subagent files do not. */
  main: boolean;
  /** Extra identity beyond path + inode (e.g. a snapshot cutoff): a change
   *  invalidates offsets and cursors exactly as a replaced file does. */
  tag?: string;
  /** Awaited before each scan of this source, so its cost is paid only by a
   *  read that reaches it. */
  prepare?: () => Promise<void>;
  extract: (text: string) => TranscriptLine | null;
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

/** Plain JSON transcript line (raw/ copies). */
function directSource(file: string, main: boolean, agentId: string | null): TranscriptSource {
  // The sweep copies over an existing snapshot in place, keeping its inode:
  // size and mtime tell the versions apart.
  let version = "missing";
  try {
    const s = statSync(file);
    version = `${s.size}:${s.mtimeMs}`;
  } catch {
    // vanished between listing and stat
  }
  return {
    path: file,
    tag: version,
    mustContain: null,
    main,
    extract: (text) => {
      const raw = parseJsonLine(text);
      return raw ? { raw, agentId: agentId ?? str(raw.agentId) } : null;
    },
  };
}

/** Transcript lines tracecap tailed into events.jsonl. `after`: keep only
 *  lines captured after this time (ms) whose uuid no `snapshots` file holds. */
function tailSource(file: string, after?: { ms: number; snapshots: string[] }): TranscriptSource {
  let held: Set<string>[] = [];
  const src: TranscriptSource = {
    path: file,
    mustContain: '"source":"tail"',
    main: true,
    extract: (text) => {
      const env = parseJsonLine(text);
      if (env?.source !== "tail") return null;
      const raw = env.raw;
      if (raw === null || typeof raw !== "object") return null;
      const r = raw as Record<string, unknown>;
      if (after) {
        const ts = typeof env.ts === "string" ? Date.parse(env.ts) : NaN;
        if (!(ts > after.ms)) return null;
        const uuid = str(r.uuid);
        if (uuid !== null && held.some((s) => s.has(uuid))) return null;
      }
      return { raw: r, agentId: str(env.agent_id) };
    },
  };
  if (after) {
    src.tag = `after:${Math.floor(after.ms)}`;
    src.prepare = async () => {
      const sets: Set<string>[] = [];
      for (const f of after.snapshots) sets.push(await snapshotUuids(f));
      held = sets;
    };
  }
  return src;
}

/** Every uuid in a snapshot file, cached by file version. The whole file: a
 *  large transcript first tailed in one batch, or a subagent outliving the
 *  main transcript, overlaps by any number of lines. */
const uuidCache = new Map<string, Set<string>>();
let cachedUuids = 0;
const MAX_CACHED_UUIDS = 2_000_000;

async function snapshotUuids(file: string): Promise<Set<string>> {
  let key: string;
  try {
    const s = statSync(file);
    key = `${file}:${s.ino}:${s.size}:${s.mtimeMs}`;
  } catch {
    return new Set();
  }
  const hit = uuidCache.get(key);
  if (hit) return hit;
  const uuids = new Set<string>();
  await scanLines(file, 0, (text) => {
    const uuid = str(parseJsonLine(text)?.uuid);
    if (uuid !== null) uuids.add(uuid);
    return true;
  });
  // ponytail: drop everything at the cap; an LRU if refills ever show up in a profile.
  if (cachedUuids + uuids.size > MAX_CACHED_UUIDS) {
    uuidCache.clear();
    cachedUuids = 0;
  }
  uuidCache.set(key, uuids);
  cachedUuids += uuids.size;
  return uuids;
}
function mtimeMs(file: string): number | null {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

export function transcriptSources(sink: Sink, dir: string): TranscriptSource[] {
  if (sink === "legacy") {
    return [
      {
        path: path.join(dir, "events.jsonl"),
        mustContain: '"rec":"line"',
        main: true,
        extract: (text) => {
          const env = parseJsonLine(text);
          if (env?.rec !== "line") return null;
          const raw = typeof env.raw === "string" ? parseJsonLine(env.raw) : null;
          const src = env.source as Record<string, unknown> | undefined;
          return raw ? { raw, agentId: str(src?.agent_id) } : null;
        },
      },
    ];
  }
  const events = path.join(dir, "events.jsonl");
  const rawMain = path.join(dir, "raw", "transcript.jsonl");
  if (!existsSync(rawMain)) return [tailSource(events)];
  const subDir = path.join(dir, "raw", "subagents");
  let subs: string[] = [];
  try {
    subs = readdirSync(subDir).filter((n) => n.endsWith(".jsonl")).sort();
  } catch {
    // no subagents
  }
  const sources = [
    directSource(rawMain, true, null),
    ...subs.map((n) => directSource(path.join(subDir, n), false, n.replace(/^agent-/, "").replace(/\.jsonl$/, ""))),
  ];
  // raw/ is the snapshot of the last SessionEnd. A resumed session keeps
  // appending to events.jsonl: those newer tailed lines follow the snapshot.
  const rawMs = mtimeMs(rawMain);
  const evMs = mtimeMs(events);
  if (rawMs !== null && evMs !== null && evMs > rawMs) {
    // Subagent copies too: the sweep keeps source mtimes, so a subagent line
    // captured after the main transcript's last write is already in its copy.
    const snapshots = [rawMain, ...subs.map((n) => path.join(subDir, n))];
    sources.push(tailSource(events, { ms: rawMs, snapshots }));
  }
  return sources;
}
/** A message's content blocks; entries that are not objects are dropped, so
 *  one malformed record cannot fail the page or index that contains it. */
function contentBlocks(content: unknown[]): { type?: unknown; text?: unknown }[] {
  return content.filter((c): c is { type?: unknown; text?: unknown } => typeof c === "object" && c !== null);
}

/** A real user prompt opens a turn: not meta, not a sidechain, not a compact
 *  summary, and text rather than a tool_result. */
export function isPrompt(raw: Record<string, unknown>): boolean {
  if (raw.type !== "user" || raw.isMeta === true || raw.isSidechain === true || raw.isCompactSummary === true) return false;
  const content = (raw.message as Record<string, unknown> | undefined)?.content;
  if (typeof content === "string") return true;
  if (!Array.isArray(content)) return false;
  const items = contentBlocks(content);
  return items.some((c) => c.type === "text") && !items.some((c) => c.type === "tool_result");
}

export function promptText(raw: Record<string, unknown>): string {
  const content = (raw.message as Record<string, unknown> | undefined)?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return contentBlocks(content)
    .filter((c) => c.type === "text" && typeof c.text === "string")
    .map((c) => c.text as string)
    .join("\n");
}

function roleOf(raw: Record<string, unknown>): FacsimileRecord["role"] {
  if (raw.isMeta === true) return "meta";
  if (raw.type === "user") return "user";
  if (raw.type === "assistant") return "assistant";
  if (raw.type === "system") return "system";
  return "meta";
}

export function toFacsimile(line: TranscriptLine, turnId: string | null): FacsimileRecord {
  const r = line.raw;
  const rec: FacsimileRecord = {
    uuid: str(r.uuid),
    parentUuid: str(r.parentUuid),
    turnId,
    ts: str(r.timestamp),
    role: roleOf(r),
    isSidechain: r.isSidechain === true,
    agentId: line.agentId,
    type: str(r.type) ?? "unknown",
    raw: r,
  };
  const logical = str(r.logicalParentUuid);
  if (logical !== null) rec.logicalParentUuid = logical;
  return rec;
}

/** Turn id a record belongs to, given the current one: a prompt opens its own
 *  (promptId, else its uuid); anything else stays in the current turn. */
export function nextTurnId(raw: Record<string, unknown>, current: string | null): string | null {
  if (!isPrompt(raw)) return current;
  return str(raw.promptId) ?? str(raw.uuid) ?? current;
}

/** Turn each subagent works for, most recently seen last. */
export type AgentTurns = [agentId: string, turnId: string | null][];

/** ponytail: a cursor carries this list in its URL, so only the most recently
 *  active agents are kept; an older one falls back to the root's turn. */
const MAX_AGENT_TURNS = 20;

/** Turn of a subagent's record: the promptId its prompt carries, inherited by
 *  its later records even after the root has moved on to another turn. An
 *  agent first seen without one belongs to `fallback`. Updates `turns`. */
export function agentTurnId(turns: AgentTurns, agentId: string, raw: Record<string, unknown>, fallback: string | null): string | null {
  const i = turns.findIndex(([a]) => a === agentId);
  const known = i < 0 ? undefined : turns.splice(i, 1)[0];
  const turn = str(raw.promptId) ?? (known ? known[1] : fallback);
  turns.push([agentId, turn]);
  if (turns.length > MAX_AGENT_TURNS) turns.shift();
  return turn;
}

/** Reads complete lines from `fromByte`, one chunk per event-loop turn, until
 *  EOF or `onLine` returns false. Returns the byte after the last line handed
 *  to `onLine` (where a resumed read starts). An oversized line is skipped. */
export async function scanLines(
  file: string,
  fromByte: number,
  onLine: (text: string) => boolean,
): Promise<number> {
  let fd: number;
  try {
    fd = openSync(file, "r");
  } catch {
    return fromByte;
  }
  try {
    const size = fstatSync(fd).size;
    let pos = fromByte;
    let carry: Buffer = Buffer.alloc(0);
    let carryStart = fromByte;
    let reads = 0;
    while (pos < size) {
      if (reads++ > 0) await nextTurn();
      const buf = Buffer.alloc(Math.min(SLICE_BYTES, size - pos));
      const n = readSync(fd, buf, 0, buf.length, pos);
      if (n === 0) break;
      pos += n;
      let data = carry.length ? Buffer.concat([carry, buf.subarray(0, n)]) : buf.subarray(0, n);
      let lineStart = carryStart;
      let nl: number;
      while ((nl = data.indexOf(NEWLINE)) !== -1) {
        const end = lineStart + nl + 1;
        if (nl > 0 && !onLine(data.toString("utf8", 0, nl))) return end;
        lineStart = end;
        data = data.subarray(nl + 1);
      }
      if (data.length > MAX_LINE_BYTES) {
        // ponytail: an oversized line is dropped whole, as FileTailer does.
        carry = Buffer.alloc(0);
        carryStart = pos;
      } else {
        carry = Buffer.from(data);
        carryStart = lineStart;
      }
    }
    return carryStart;
  } finally {
    closeSync(fd);
  }
}

/** Per-session transcript index: turns and counts. Built incrementally: each
 *  build resumes every source where the last one stopped. */
export interface TranscriptIndex {
  offsets: number[];
  /** Identity (path + inode) of the source each offset belongs to. */
  sourceIds: string[];
  turn: string | null;
  turns: TurnInfo[];
  total: number;
  steps: number;
  agents: Set<string>;
  aiTitle: string | null;
  firstPrompt: string | null;
  slug: string | null;
  gitBranch: string | null;
}

export function emptyIndex(): TranscriptIndex {
  return { offsets: [], sourceIds: [], turn: null, turns: [], total: 0, steps: 0, agents: new Set(), aiTitle: null, firstPrompt: null, slug: null, gitBranch: null };
}

/** Folds one transcript line into the index. */
export function indexLine(ix: TranscriptIndex, line: TranscriptLine, main: boolean): void {
  const r = line.raw;
  ix.total++;
  if (line.agentId !== null) ix.agents.add(line.agentId);
  if (r.type === "ai-title" && typeof r.aiTitle === "string") ix.aiTitle = r.aiTitle;
  if (ix.slug === null && typeof r.slug === "string") ix.slug = r.slug;
  if (ix.gitBranch === null && typeof r.gitBranch === "string") ix.gitBranch = r.gitBranch;
  const ts = str(r.timestamp);
  if (main && line.agentId === null) {
    const next = nextTurnId(r, ix.turn);
    if (next !== null && next !== ix.turn) {
      const prompt = promptText(r);
      if (ix.firstPrompt === null && !prompt.trimStart().startsWith("<")) ix.firstPrompt = prompt;
      ix.turns.push({ turnId: next, index: ix.turns.length, prompt: prompt.slice(0, 500), startTs: ts, endTs: ts, stepCount: 0, traceId: null });
      ix.turn = next;
    }
  }
  const cur = ix.turns.at(-1);
  // Root lines only: subagent envelopes in events.jsonl must not inflate the
  // parent turn (raw/subagents/* files are not `main` either).
  if (main && line.agentId === null && cur && ix.turn === cur.turnId) {
    if (ts !== null) cur.endTs = ts;
    if (r.type === "assistant") cur.stepCount++;
  }
  if (r.type === "assistant") ix.steps++;
}

function sourceId(src: TranscriptSource): string {
  let ino = "missing";
  try {
    ino = String(statSync(src.path).ino);
  } catch {
    // not written yet
  }
  return `${src.path}#${ino}${src.tag === undefined ? "" : `#${src.tag}`}`;
}

/** Identity of a source set: every file's path + inode + tag, hashed. Bound
 *  into each facsimile cursor so a cursor never resumes against other files. */
export function sourceGeneration(sources: TranscriptSource[]): string {
  return generationOf(sources.map(sourceId));
}

function generationOf(ids: string[]): string {
  return createHash("sha1").update(ids.join("\n")).digest("base64url").slice(0, 16);
}

/** The source generation an index was built against; equal to
 *  sourceGeneration() of the current sources while the index is current. */
export function indexGeneration(ix: TranscriptIndex): string {
  return generationOf(ix.sourceIds);
}

/** Brings `ix` up to date with `sources`. Offsets are only valid against the
 *  file they were read from: when the source set changes (events.jsonl
 *  replaced by a raw/transcript.jsonl copy at SessionEnd, a new snapshot
 *  cutoff after a resume, a file replaced or truncated, a subagent file
 *  sorted in ahead of known ones), the index is rebuilt from scratch rather
 *  than resumed. Returns the index to keep. */
export async function buildIndex(prev: TranscriptIndex, sources: TranscriptSource[]): Promise<TranscriptIndex> {
  const ids = sources.map(sourceId);
  const resumable = prev.sourceIds.every((id, i) => {
    if (ids[i] !== id) return false;
    try {
      return statSync((sources[i] as TranscriptSource).path).size >= (prev.offsets[i] ?? 0);
    } catch {
      return (prev.offsets[i] ?? 0) === 0;
    }
  });
  const ix = resumable ? prev : emptyIndex();
  ix.sourceIds = ids;
  try {
    for (let i = 0; i < sources.length; i++) {
      const src = sources[i] as TranscriptSource;
      await src.prepare?.();
      ix.offsets[i] = await scanLines(src.path, ix.offsets[i] ?? 0, (text) => {
        if (src.mustContain !== null && !text.includes(src.mustContain)) return true;
        const line = src.extract(text);
        if (line) indexLine(ix, line, src.main);
        return true;
      });
    }
  } catch (err) {
    // Lines read before the failure are already folded in, but their offset is
    // lost: no source set matches this id, so the next build starts over.
    ix.sourceIds = ["failed"];
    throw err;
  }
  return ix;
}

/** Opaque facsimile cursor: source generation, source index, byte offset,
 *  main-transcript turn in force there, and each recent subagent's turn. */
export interface Cursor {
  g: string;
  f: number;
  o: number;
  t: string | null;
  a: AgentTurns;
}

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString("base64url");
}

/** null on anything malformed: the route answers 400. */
export function decodeCursor(s: string): Cursor | null {
  try {
    const c = JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as Partial<Cursor>;
    if (typeof c.g !== "string") return null;
    if (!Number.isInteger(c.f) || (c.f as number) < 0 || !Number.isInteger(c.o) || (c.o as number) < 0) return null;
    if (c.t !== null && typeof c.t !== "string") return null;
    if (!Array.isArray(c.a) || !c.a.every((x) => Array.isArray(x) && typeof x[0] === "string" && (x[1] === null || typeof x[1] === "string"))) return null;
    return { g: c.g, f: c.f as number, o: c.o as number, t: c.t, a: c.a };
  } catch {
    return null;
  }
}

/** True when the file under a cursor is now shorter than its offset: it was
 *  truncated or rewritten in place, and the offset means nothing there. */
export function pastEnd(sources: TranscriptSource[], cursor: Cursor): boolean {
  const src = sources[cursor.f];
  if (!src || cursor.o === 0) return false;
  try {
    return statSync(src.path).size < cursor.o;
  } catch {
    return true;
  }
}

/** One page of facsimile records from `cursor`, in source order. The caller
 *  checks `cursor.g` against the current sources first. */
export async function readFacsimilePage(
  sources: TranscriptSource[],
  cursor: Cursor,
  limit: number,
): Promise<{ records: FacsimileRecord[]; next: Cursor | null }> {
  const records: FacsimileRecord[] = [];
  const { g } = cursor;
  const a: AgentTurns = [...cursor.a];
  let { f, o, t } = cursor;
  while (f < sources.length) {
    const src = sources[f] as TranscriptSource;
    await src.prepare?.();
    // `t` is the root's turn; subagent records leave it alone, so a main
    // source after the subagent files continues it.
    o = await scanLines(src.path, o, (text) => {
      if (src.mustContain !== null && !text.includes(src.mustContain)) return true;
      const line = src.extract(text);
      if (!line) return true;
      if (line.agentId !== null) records.push(toFacsimile(line, agentTurnId(a, line.agentId, line.raw, src.main ? t : null)));
      else {
        if (src.main) t = nextTurnId(line.raw, t);
        records.push(toFacsimile(line, src.main ? t : null));
      }
      return records.length < limit;
    });
    if (records.length >= limit) return { records, next: { g, f, o, t, a } };
    f++;
    o = 0;
  }
  return { records, next: null };
}