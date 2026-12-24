// Session registry: the shared orchestrator between sse.ts (live + catch-up
// stream) and routes.ts (REST reads). Owns all per-session tailer state.
// Read-only downstream: never opens .offsets.json, never writes to any sink
// file (architecture.md §3 item 5, sse-protocol.md §4).
import { EventEmitter } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { FSWatcher } from "chokidar";
import {
  legacyToDashEvent,
  mergeLegacyEnvelopes,
  parseLegacyLine,
  parseTracecapLine,
  tracecapToDashEvent,
  type LegacyEnvelope,
} from "./adapter.js";
import { FileTailer, readEdgeLines, readTailLines, type TailResult } from "./tailer.js";
import { projectRootOf } from "./projects.js";
import {
  buildIndex,
  agentTurnId,
  decodeCursor,
  emptyIndex,
  encodeCursor,
  isPrompt,
  nextTurnId,
  pastEnd,
  promptText,
  readFacsimilePage,
  indexGeneration,
  sourceGeneration,
  toFacsimile,
  transcriptSources,
  type AgentTurns,
  type TranscriptIndex,
} from "./transcript.js";
import type { DashEvent, FacsimileAppend, FacsimilePage, ProjectInfo, SessionInfo, Sink, TurnInfo } from "./types.js";
import { watchSinkRoot } from "./watcher.js";

interface SessionState {
  sink: Sink;
  sessionId: string;
  dir: string;
  status: "live" | "ended";
  lastSeq: number;
  cwd: string | null;
  startedAt: string | null;
  lastTs: string | null;
  agentKind: string | null;
  history: DashEvent[]; // seq-ordered, per session — serves `since=` catch-up
  seqIndex: Map<number, unknown>; // seq -> raw payload, for /raw?seq=
  legacyTailers?: { events: FileTailer; control: FileTailer };
  tracecapTailers?: { events: FileTailer };
  /** False once history+seqIndex have been released to bound total memory.
   *  Metadata (cwd/startedAt/lastTs/lastSeq/agentKind) survives release, so a
   *  released session still appears correctly in the session list. */
  hydrated: boolean;
  /** Monotonic counter marking the last hydrate, for LRU eviction. */
  hydratedAt: number;
  /** Set while a disk load re-reads history: events up to `seq` were already
   *  announced (emitted live, or listed by the boot index) and are recorded but
   *  not re-emitted.
   *  Anything past them was appended since and is emitted, as the load
   *  consumes it and the watcher's next poll will find nothing (Codex P2,
   *  PR #8). Per session: a global flag let one session's load swallow every
   *  other session's live events. */
  replayThrough: { seq: number } | null;
  /** Discovered live and not read yet: its first load streams the backlog. */
  arriving: boolean;
  /** Callers using, or waiting for, the history window; it is not evicted meanwhile. */
  readers: number;
  /** The in-flight disk load, shared by every concurrent reader. */
  loading?: Promise<void> | undefined;
  title: string | null;
  /** True while `title` is the first prompt, so an ai-title record replaces it. */
  titleIsPrompt: boolean;
  slug: string | null;
  gitBranch: string | null;
  /** Transcript index (turns, counts), built on first /turns or /facsimile read. */
  index: TranscriptIndex | null;
  /** The in-flight index build, shared by concurrent readers. */
  indexing?: Promise<TranscriptIndex> | undefined;
  /** Turn in force for live transcript lines (SSE `facsimile`). */
  liveTurn: string | null;
  /** The same for each subagent's records. */
  agentTurns: AgentTurns;
}

const TITLE_MAX = 120;

/** Text parsed per event-loop turn while loading a window. ~40 ms of work at
 *  the measured ~25 MB/s, the event-loop stall ceiling of one slice. */
const SLICE_BYTES = 1024 * 1024;

const nextTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const ROOT_LINEAGE = { id: null, depth: 0, parentToolUseId: null } as const;

/** Best-effort producer discriminator from a raw hook payload's
 *  transcript_path (".../.claude/projects/..." vs ".../.codex/..."). */
function agentKindOf(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) return null;
  const tp = (raw as Record<string, unknown>).transcript_path;
  if (typeof tp !== "string") return null;
  if (tp.includes("/.claude/") || tp.includes("\\.claude\\")) return "claude";
  if (tp.includes("/.codex/") || tp.includes("\\.codex\\")) return "codex";
  return null;
}

/** Last-write time of a session: its events.jsonl (appends do not touch the
 *  directory mtime), else the directory, else 0. Orders the boot index. */
async function sessionMtime(dir: string): Promise<number> {
  for (const p of [path.join(dir, "events.jsonl"), dir]) {
    try {
      return (await stat(p)).mtimeMs;
    } catch {
      // next candidate
    }
  }
  return 0;
}

/** Bounded ring window per session, mirroring the web client's own
 *  `MAX_EVENTS` cap (web/src/stores/sessionStore.ts) — server-side history was
 *  previously unbounded (perf-findings.md Finding 2: ~450MB RSS holding every
 *  event ever tailed, for every session, forever). Evicted events remain
 *  addressable by seq only if still on disk — /raw?seq= has no disk-fallback
 *  (routes.ts reads seqIndex only), so an evicted seq now returns the existing
 *  404 "seq not seen" path rather than stale/incorrect data. Building a
 *  disk-refetch fallback is out of scope here (same POST-V1 boundary as full
 *  REST-paginated backlog, fix-wave-plan.md). */
export const MAX_EVENTS = 6000;

/** Per-session history was already bounded (MAX_EVENTS, above), but nothing
 *  bounded the NUMBER of sessions holding one: scanExisting() drains every
 *  session dir on disk at boot, so heap scaled with total sink volume rather
 *  than with what any client is viewing. At ~1833 sessions that crossed Node's
 *  ~2GB default old-space cap and the server entered a crash loop
 *  (2026-09-18 incident). Sessions are therefore released after their boot
 *  drain and re-hydrated from disk on demand, with at most MAX_HYDRATED
 *  holding history at once.
 *
 *  The web client already pins every session except the one being viewed at
 *  its current lastSeq (web/src/lib/sessionStream.ts buildScopedSince), so in
 *  normal operation exactly one session hydrates per view. This cap is the
 *  backstop for a client that connects with no `since=` at all. */
export const MAX_HYDRATED = 12;

/** Longest wait before a live -> idle transition reaches connected clients. */
const IDLE_CHECK_MS = 30_000;

/** Backoff bounds for retrying a read after a transient fs error. */
export const RETRY_MIN_MS = 1000;
export const RETRY_MAX_MS = 60_000;

/** Errors that a later read can succeed past: host memory pressure and I/O
 *  hiccups over the bind mount. EACCES/ENOENT are not retried; the next
 *  watcher event reads again anyway. */
const TRANSIENT_FS_CODES = new Set(["ENOMEM", "EIO", "EAGAIN", "EBUSY", "EMFILE", "ENFILE", "ETIMEDOUT"]);
export function isTransientFsError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && TRANSIENT_FS_CODES.has(code);
}

/** Boot-scan progress, served by /healthz. */
export interface ScanStatus {
  ready: boolean;
  indexed: number;
  total: number;
}

export class SessionRegistry extends EventEmitter {
  private sessions = new Map<string, SessionState>();
  private watchers: FSWatcher[] = [];
  /** Monotonic tick for LRU ordering of hydrated sessions. */
  private hydrateClock = 0;
  private scan: ScanStatus = { ready: false, indexed: 0, total: 0 };
  private stopped = false;
  private idleTimer: NodeJS.Timeout | undefined;
  /** Pending backoff retries after transient fs errors, keyed by what they retry. */
  private retries = new Map<string, { delay: number; timer: NodeJS.Timeout | null }>();
  /** Reads of cold sessions the watcher asked for, run one at a time. */
  private coldReads = new Map<string, () => Promise<void>>();
  private drainingColdReads = false;

  constructor(
    private readonly traceDir: string,
    private readonly traceRoot: string,
    /** A session not written for this long is "idle" (TRACEDECK_IDLE_AFTER_MS). */
    private readonly idleAfterMs: number,
  ) {
    super();
  }

  scanStatus(): ScanStatus {
    return { ...this.scan };
  }

  /** Indexes every session on disk, then starts the watchers. Asynchronous and
   *  yielding (INC-2026-12-008): the caller listens first, so /healthz answers
   *  while a large sink is still being indexed and the list fills in. */
  async start(): Promise<void> {
    await this.scanExisting("tracecap", this.traceDir);
    await this.scanExisting("legacy", this.traceRoot);
    this.scan.ready = true;
    this.emit("session-list-changed");
    if (this.stopped) return;
    // Going idle is the absence of an event, so nothing else announces it.
    let live = this.liveIds();
    this.idleTimer = setInterval(() => {
      const next = this.liveIds();
      if (next === live) return;
      live = next;
      this.emit("session-list-changed");
    }, Math.min(this.idleAfterMs, IDLE_CHECK_MS));
    this.idleTimer.unref();
    this.watchers.push(
      watchSinkRoot("tracecap", this.traceDir, {
        onSessionAdded: (id) => this.ensureSession("tracecap", this.traceDir, id, true),
        onSessionRemoved: (id) => this.markDeleted("tracecap", id),
        onFileChanged: (id, file) => this.handleFileChanged("tracecap", id, file),
        onReady: () => this.rescanAfterReady("tracecap", this.traceDir),
        onError: () => this.rescanWithBackoff("tracecap", this.traceDir),
      }),
    );
    this.watchers.push(
      watchSinkRoot("legacy", this.traceRoot, {
        onSessionAdded: (id) => this.ensureSession("legacy", this.traceRoot, id, true),
        onSessionRemoved: (id) => this.markDeleted("legacy", id),
        onFileChanged: (id, file) => this.handleFileChanged("legacy", id, file),
        onReady: () => this.rescanAfterReady("legacy", this.traceRoot),
        onError: () => this.rescanWithBackoff("legacy", this.traceRoot),
      }),
    );
  }

  /** The sessions currently listed "live", as one comparable string. */
  private liveIds(): string {
    return this.listSessions().filter((s) => s.status === "live").map((s) => s.sessionId).sort().join();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearInterval(this.idleTimer);
    for (const r of this.retries.values()) if (r.timer) clearTimeout(r.timer);
    this.retries.clear();
    await Promise.all(this.watchers.map((w) => w.close()));
  }

  /** ONE row per sessionId (S5, D3 display merge): tracecap is the primary
   *  sink when both hold the session, the other fills its gaps. */
  listSessions(): SessionInfo[] {
    const groups = new Map<string, SessionState[]>();
    for (const s of this.sessions.values()) {
      const g = groups.get(s.sessionId);
      if (g) g.push(s);
      else groups.set(s.sessionId, [s]);
    }
    const now = Date.now();
    const rows: SessionInfo[] = [];
    for (const g of groups.values()) {
      g.sort((a, b) => (a.sink === b.sink ? 0 : a.sink === "tracecap" ? -1 : 1));
      const p = g[0] as SessionState;
      const pick = <T>(f: (s: SessionState) => T | null): T | null => {
        for (const s of g) {
          const v = f(s);
          if (v !== null) return v;
        }
        return null;
      };
      const tsList = (f: (s: SessionState) => string | null): string[] =>
        g.map(f).filter((t): t is string => t !== null).sort();
      const lastTs = tsList((s) => s.lastTs).at(-1) ?? null;
      const status = g.every((s) => s.status === "ended")
        ? "ended"
        : lastTs === null || now - Date.parse(lastTs) > this.idleAfterMs // no event ever: not live
          ? "idle"
          : "live";
      const ix = pick((s) => s.index);
      const cwd = pick((s) => s.cwd);
      rows.push({
        sink: p.sink,
        sinks: g.map((s) => s.sink),
        sessionId: p.sessionId,
        status,
        lastSeq: p.lastSeq,
        lastSeqs: Object.fromEntries(g.map((s) => [s.sink, s.lastSeq])),
        cwd,
        startedAt: tsList((s) => s.startedAt)[0] ?? null,
        lastTs,
        agentKind: pick((s) => s.agentKind),
        title: pick((s) => (s.titleIsPrompt ? null : s.title)) ?? pick((s) => s.title),
        slug: pick((s) => s.slug),
        gitBranch: pick((s) => s.gitBranch),
        projectId: cwd === null ? null : projectRootOf(cwd),
        counts: {
          turns: ix?.turns.length ?? null,
          steps: ix?.steps ?? null,
          agents: ix?.agents.size ?? null,
          events: p.lastSeq,
        },
      });
    }
    return rows;
  }

  /** GET /api/projects: sessions grouped by project root (S1). */
  listProjects(): ProjectInfo[] {
    const byId = new Map<string, ProjectInfo>();
    for (const s of this.listSessions()) {
      if (s.projectId === null) continue;
      const p = byId.get(s.projectId) ?? { id: s.projectId, name: path.posix.basename(s.projectId) || s.projectId, root: s.projectId, sessionCount: 0, lastTs: null };
      p.sessionCount++;
      if (s.lastTs !== null && (p.lastTs === null || s.lastTs > p.lastTs)) p.lastTs = s.lastTs;
      byId.set(p.id, p);
    }
    return [...byId.values()].sort((a, b) => (b.lastTs ?? "").localeCompare(a.lastTs ?? ""));
  }

  /** The session's transcript index, brought up to date with the files
   *  (incremental: only bytes appended since the last build are read). */
  async transcriptIndex(sink: Sink, sessionId: string): Promise<TranscriptIndex | undefined> {
    const state = this.sessions.get(this.key(sink, sessionId));
    if (!state) return undefined;
    state.indexing ??= buildIndex(state.index ?? emptyIndex(), transcriptSources(sink, state.dir))
      .then((ix) => {
        const changed = state.index === null;
        state.index = ix;
        state.liveTurn ??= ix.turn;
        // The index saw the whole transcript: its first prompt beats one
        // noted from a later window.
        if (state.titleIsPrompt) state.title = null;
        if (ix.aiTitle !== null) this.setTitle(state, ix.aiTitle, false);
        else if (ix.firstPrompt !== null) this.setTitle(state, ix.firstPrompt, true);
        state.slug ??= ix.slug;
        state.gitBranch ??= ix.gitBranch;
        if (changed) this.emit("session-list-changed");
        return ix;
      })
      .finally(() => {
        state.indexing = undefined;
      });
    return state.indexing;
  }

  async turns(sink: Sink, sessionId: string): Promise<TurnInfo[] | undefined> {
    return (await this.transcriptIndex(sink, sessionId))?.turns;
  }

  /** One facsimile page. undefined: unknown session; null: malformed cursor;
   *  "stale": the cursor was issued against other source files (a raw/
   *  snapshot appeared or changed, a file was replaced): restart at page 1. */
  async facsimile(sink: Sink, sessionId: string, cursor: string | null, limit: number): Promise<FacsimilePage | null | "stale" | undefined> {
    const state = this.sessions.get(this.key(sink, sessionId));
    if (!state) return undefined;
    const decoded = cursor === null ? undefined : decodeCursor(cursor);
    if (decoded === null) return null;
    const sources = transcriptSources(sink, state.dir);
    const g = sourceGeneration(sources);
    if (decoded !== undefined && (decoded.g !== g || pastEnd(sources, decoded))) return "stale";
    // A page is a sequential read from the cursor; it never waits for the
    // index, whose first build of a multi-GB session takes minutes over the
    // bind mount (151 s for 3.7 GB, integration smoke 2026-12-21). The index
    // is brought up to date in the background, and `total` stays null until
    // an index of these same sources exists.
    this.transcriptIndex(sink, sessionId).catch((err: unknown) => {
      console.error(`[tracedeck] transcript index failed for ${sink} ${sessionId}:`, err);
    });
    const page = await readFacsimilePage(sources, decoded ?? { g, f: 0, o: 0, t: null, a: [] }, limit);
    const ix = state.index;
    const total = ix !== null && indexGeneration(ix) === g ? ix.total : null;
    return { records: page.records, nextCursor: page.next === null ? null : encodeCursor(page.next), total };
  }

  private setTitle(state: SessionState, text: string, fromPrompt: boolean): void {
    if (fromPrompt && state.title !== null) return;
    const t = text.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
    // Harness-injected prompts (<command-name>, <task-notification>,
    // <cross-session-message> ...) open turns but make poor titles.
    if (fromPrompt && t.startsWith("<")) return;
    if (!t) return;
    state.title = t;
    state.titleIsPrompt = fromPrompt;
  }

  /** List metadata carried by a transcript line or a hook payload. */
  private noteRaw(state: SessionState, e: DashEvent): void {
    if (typeof e.raw !== "object" || e.raw === null) return;
    const r = e.raw as Record<string, unknown>;
    if (r.type === "ai-title" && typeof r.aiTitle === "string") this.setTitle(state, r.aiTitle, false);
    else if (e.kind === "line" && isPrompt(r)) this.setTitle(state, promptText(r), true);
    else if (e.kind === "hook" && e.event === "UserPromptSubmit" && typeof r.prompt === "string") this.setTitle(state, r.prompt, true);
    if (state.slug === null && typeof r.slug === "string") state.slug = r.slug;
    if (state.gitBranch === null && typeof r.gitBranch === "string") state.gitBranch = r.gitBranch;
  }

  /** Number of sessions currently holding a history window. Diagnostics and
   *  tests only -- the memory ceiling this bounds is the point of the cap. */
  hydratedSessionCount(): number {
    let n = 0;
    for (const s of this.sessions.values()) if (s.hydrated) n++;
    return n;
  }

  getSessionDir(sink: Sink, sessionId: string): string | undefined {
    return this.sessions.get(this.key(sink, sessionId))?.dir;
  }

  getManifestBody(sink: Sink, sessionId: string): unknown {
    const state = this.sessions.get(this.key(sink, sessionId));
    if (!state) return undefined;
    const manifestPath = path.join(state.dir, "manifest.json");
    if (!existsSync(manifestPath)) return undefined;
    try {
      return JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    } catch {
      return undefined;
    }
  }

  async getRawBySeq(sink: Sink, sessionId: string, seq: number): Promise<unknown> {
    const state = this.sessions.get(this.key(sink, sessionId));
    if (!state) return undefined;
    return this.withWindow(state, () => state.seqIndex.get(seq));
  }

  /** Runs `use` on a session's history window, loading it from disk first if
   *  it is cold (released, or boot-indexed and never read). Concurrent callers
   *  share one load. The session cannot be evicted until `use` has run: when
   *  it could, more than MAX_HYDRATED concurrent loads evicted each other
   *  before any caller resumed and reloaded forever, in microtasks, so the
   *  event loop never turned again (INC-2026-12-018). */
  private async withWindow<T>(state: SessionState, use: () => T): Promise<T> {
    state.hydratedAt = ++this.hydrateClock;
    state.readers++;
    try {
      if (!state.hydrated) {
        state.loading ??= this.load(state, state.arriving).finally(() => {
          state.loading = undefined;
        });
        await state.loading;
      }
      return use();
    } finally {
      state.readers--;
      this.evictBeyondCap();
    }
  }
  /** Drops a session's history window and seq index. Metadata is retained, so
   *  listSessions() is unaffected and the session stays addressable. */
  private release(state: SessionState): void {
    if (!state.hydrated) return;
    state.history = [];
    state.seqIndex = new Map();
    state.hydrated = false;
  }

  /** Fresh tailers at byte 0 of the session's files. */
  private attachTailers(state: SessionState): void {
    if (state.sink === "legacy") {
      state.legacyTailers = {
        events: new FileTailer(path.join(state.dir, "events.jsonl")),
        control: new FileTailer(path.join(state.dir, "control.jsonl")),
      };
    } else {
      state.tracecapTailers = { events: new FileTailer(path.join(state.dir, "events.jsonl")) };
    }
  }

  /** Fills a session's history window from disk without holding the event
   *  loop. tracecap events.jsonl is read backward to its last MAX_EVENTS lines
   *  (the ring would keep only those anyway) and its tailer resumes at the
   *  window's end; legacy files drain one batch
   *  per event-loop turn. A cold open used to drain the whole file
   *  synchronously: ~40 ms per MB, 140 s for a 3.55 GB session, with every
   *  client and /healthz frozen (tolerance sweep 2026-12-11).
   *
   *  `emit` false (a re-read): events already announced are recorded but not
   *  re-emitted, or every connected SSE stream would see duplicate ids; ones
   *  appended since are emitted (replayThrough). `emit` true: a live arrival,
   *  streamed to clients now. */
  private async load(state: SessionState, emit: boolean): Promise<void> {
    state.replayThrough = emit ? null : { seq: state.lastSeq };
    state.arriving = false;
    try {
      if (state.sink === "tracecap") {
        const eventsPath = path.join(state.dir, "events.jsonl");
        const window = await readTailLines(eventsPath, MAX_EVENTS);
        state.tracecapTailers = { events: new FileTailer(eventsPath, undefined, undefined, window.end, window.ino) };
        let parsed = 0;
        for (const text of window.lines) {
          const rec = parseTracecapLine(text);
          const dashEvent = rec ? tracecapToDashEvent(rec) : null;
          if (dashEvent) this.recordAndEmit(state, dashEvent);
          parsed += text.length;
          if (parsed >= SLICE_BYTES) {
            parsed = 0;
            await nextTurn();
          }
        }
      } else {
        this.attachTailers(state);
      }
      while (this.step(state)) await nextTurn();
      state.hydrated = true;
    } catch (err) {
      // Unreadable file: stay cold, so the next read retries from scratch
      // instead of serving a partial window as if it were complete.
      state.history = [];
      state.seqIndex = new Map();
      throw err;
    } finally {
      state.replayThrough = null;
      if (emit) this.emit("session-list-changed");
    }
  }

  /** Keeps at most MAX_HYDRATED sessions holding history, releasing the
   *  least-recently-used first. A session in use is never evicted, so the cap
   *  can be exceeded until its readers are done. */
  private evictBeyondCap(): void {
    const hydrated = [...this.sessions.values()].filter((s) => s.hydrated);
    const over = hydrated.length - MAX_HYDRATED;
    if (over <= 0) return;
    hydrated
      .filter((s) => s.readers === 0)
      .sort((a, b) => a.hydratedAt - b.hydratedAt)
      .slice(0, over)
      .forEach((s) => this.release(s));
  }
  /** History entries with seq > since, for a client's replay/catch-up cursor. */
  async historySince(sink: Sink, sessionId: string, since: number): Promise<DashEvent[]> {
    const state = this.sessions.get(this.key(sink, sessionId));
    if (!state) return [];
    // A cursor at or past the session's head means the caller is pinning this
    // session, not reading it -- the scoped-stream case for every session the
    // client is NOT viewing. Answer from metadata without paying a hydrate.
    if (since >= state.lastSeq) return [];
    return this.withWindow(state, () => state.history.filter((e) => e.seq > since));
  }

  async fullHistory(sink: Sink, sessionId: string): Promise<DashEvent[]> {
    const state = this.sessions.get(this.key(sink, sessionId));
    if (!state) return [];
    return this.withWindow(state, () => [...state.history]);
  }

  private key(sink: Sink, sessionId: string): string {
    return `${sink}:${sessionId}`;
  }

  /** chokidar `ready` handler: a rejection here would be unhandled. */
  private rescanAfterReady(sink: Sink, root: string): void {
    this.scanExisting(sink, root, true).catch((err: unknown) => {
      console.error(`[tracedeck] rescan after ready failed for ${sink} ${root}:`, err);
    });
  }

  /** Boot index (announce=false) and the post-`ready` rescan (announce=true). The rescan
   *  covers appends/creates that landed between the boot index and chokidar's baseline
   *  stat: warm sessions are polled once, and a cold session is re-indexed so its
   *  history stays empty until a real read hydrates it from byte 0 (no duplicate seqs).
   *  Newest sessions first, one session per event-loop turn (INC-2026-12-008). */
  private async scanExisting(sink: Sink, root: string, announce = false): Promise<void> {
    if (!existsSync(root)) return;
    const names = (await readdir(root, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
    if (!announce) this.scan.total += names.length;
    const mtimes = new Map(
      await Promise.all(names.map(async (n) => [n, await sessionMtime(path.join(root, n))] as const)),
    );
    names.sort((a, b) => (mtimes.get(b) ?? 0) - (mtimes.get(a) ?? 0));
    for (const name of names) {
      try {
        const state = this.sessions.get(this.key(sink, name));
        if (!state) this.ensureSession(sink, root, name, announce);
        else if (state.hydrated) this.pollSession(state);
        else this.indexMetadata(state);
      } catch (err) {
        // One unreadable session (ENOMEM/EIO over the bind mount) must not end the scan.
        console.error(`[tracedeck] scan failed for ${sink} ${name}:`, err);
      }
      if (!announce && ++this.scan.indexed % 250 === 0) this.emit("session-list-changed");
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }

  private ensureSession(sink: Sink, root: string, sessionId: string, announce: boolean): void {
    const k = this.key(sink, sessionId);
    if (this.sessions.has(k)) return;
    const state: SessionState = {
      sink,
      sessionId,
      dir: path.join(root, sessionId),
      status: "live",
      lastSeq: 0,
      cwd: null,
      startedAt: null,
      lastTs: null,
      agentKind: null,
      history: [],
      seqIndex: new Map(),
      hydrated: false,
      hydratedAt: ++this.hydrateClock,
      replayThrough: null,
      arriving: false,
      readers: 0,
      title: null,
      titleIsPrompt: false,
      slug: null,
      gitBranch: null,
      index: null,
      liveTurn: null,
      agentTurns: [],
    };
    this.sessions.set(k, state);
    // A session discovered by the boot scan is cold by definition: nothing is
    // watching it yet. Index its list metadata from bounded head/tail windows
    // and hold no history or tailers; a real read hydrates it from byte 0.
    // Draining every file here held boot to total sink volume -- 17.45 GB,
    // >20 min, ENOMEM (INC-2026-12-008; the 2026-09-18 OOM before it).
    if (!announce) {
      this.indexMetadata(state);
      // Clients connected before the scan reached this session replay its
      // backlog now (sse.ts); the boot scan runs after listen.
      this.emit("session-indexed", { sink, sessionId });
      return;
    }
    // Live arrival: a writer is active, so load what exists (chokidar's
    // ignoreInitial:true means pre-existing bytes raise no watcher event),
    // stream it to clients now, and stay hydrated. The directory may already
    // hold a large file (a session moved back from cold storage), so this is
    // the same bounded, yielding load as a re-read; metadata comes from the
    // file edges first, as the tail window does not hold the session's start.
    this.indexMetadata(state);
    state.arriving = true;
    this.handleFileChanged(sink, sessionId, "events.jsonl");
    this.emit("session-list-changed");
  }

  /** Session-list metadata (lastSeq, lastTs, startedAt, cwd, agentKind) from the
   *  first and last bytes of each file -- startedAt/cwd/agentKind from the head,
   *  lastSeq/lastTs from the tail, since every sink file is append-only and
   *  seq-ordered. Reads O(window) per file, never the whole file. */
  private indexMetadata(state: SessionState): void {
    const file = (name: string) => path.join(state.dir, name);
    const sources: [string, (text: string) => DashEvent | null][] =
      state.sink === "legacy"
        ? (["events", "control"] as const).map((kind) => [
            file(`${kind}.jsonl`),
            (text: string) => {
              const env = parseLegacyLine(text, kind);
              return env ? legacyToDashEvent(env) : null;
            },
          ])
        : [
            [
              file("events.jsonl"),
              (text) => {
                const rec = parseTracecapLine(text);
                return rec ? tracecapToDashEvent(rec) : null;
              },
            ],
          ];
    for (const [filePath, toDash] of sources) {
      for (const text of readEdgeLines(filePath, "head")) {
        const e = toDash(text);
        if (!e) continue;
        if (state.startedAt === null) state.startedAt = e.ts;
        if (state.cwd === null && e.cwd) state.cwd = e.cwd;
        if (state.agentKind === null) state.agentKind = agentKindOf(e.raw);
        this.noteRaw(state, e);
      }
      for (const text of readEdgeLines(filePath, "tail")) {
        const e = toDash(text);
        if (!e) continue;
        this.noteRaw(state, e);
        if (e.seq >= state.lastSeq) {
          state.lastSeq = e.seq;
          state.lastTs = e.ts;
        }
      }
    }
  }

  private markDeleted(sink: Sink, sessionId: string): void {
    const state = this.sessions.get(this.key(sink, sessionId));
    if (!state || state.status === "ended") return;
    state.status = "ended";
    const marker: DashEvent = {
      schemaV: 1,
      sink,
      sessionId,
      seq: state.lastSeq + 1,
      ts: new Date().toISOString(),
      kind: "marker",
      event: "session-deleted",
      toolName: null,
      cwd: null,
      permissionMode: null,
      agent: ROOT_LINEAGE,
      idx: null,
      source: null,
      raw: { synthesized: true },
    };
    state.lastSeq = marker.seq;
    this.pushHistory(state, marker);
    this.emit("event", marker);
    this.emit("session-list-changed");
  }

  private handleFileChanged(sink: Sink, sessionId: string, fileName: string): void {
    const state = this.sessions.get(this.key(sink, sessionId));
    if (!state) {
      // A file appeared before its addDir was processed (race) — recover.
      const root = sink === "legacy" ? this.traceRoot : this.traceDir;
      this.ensureSession(sink, root, sessionId, true);
      return;
    }
    if (fileName === "manifest.json") {
      this.emit("manifest", { sink, sessionId, seq: state.lastSeq });
      return;
    }
    // A released session that starts being written again must be re-read from
    // disk first, otherwise its history would hold only the new tail and a
    // viewer would see a truncated session. The load may yield; the poll runs
    // once it is done, so the two never read the same tailer at once.
    // The poll runs in a continuation, outside the watcher's per-event
    // try/catch, so it is caught here: an unreadable file (EACCES while the
    // host writer holds it) costs this event, not the process
    // (INC-2026-12-008; crashed the bench on the real corpus, 2026-12-11).
    // A transient failure (ENOMEM/EIO under host memory pressure,
    // INC-2026-12-013) is retried with backoff: the tailer cursor did not
    // move, so the retry delivers the same bytes even if the file stops changing.
    const retryKey = `poll:${this.key(sink, sessionId)}`;
    const read = (): Promise<void> =>
      this.withWindow(state, () => {
        this.pollSession(state);
        this.retrySucceeded(retryKey);
      })
        .catch((err: unknown) => {
          console.error(`[tracedeck] poll failed for ${sink} ${sessionId}:`, err);
          if (isTransientFsError(err)) this.retryLater(retryKey, () => this.handleFileChanged(sink, sessionId, fileName));
        });
    if (state.hydrated || state.loading) void read();
    else this.queueColdRead(this.key(sink, sessionId), read);
  }

  /** Runs cold reads one at a time, most recently changed first. A bulk sync
   *  touches thousands of old files at once; loading them all concurrently put
   *  one slice of every load into each event-loop turn, and no request was
   *  served for minutes (INC-2026-12-018). Newest first keeps a session that is
   *  being written now ahead of the backlog. */
  private queueColdRead(key: string, read: () => Promise<void>): void {
    this.coldReads.delete(key); // re-insert: Map order is the change order
    this.coldReads.set(key, read);
    if (!this.drainingColdReads) void this.drainColdReads();
  }

  private async drainColdReads(): Promise<void> {
    this.drainingColdReads = true;
    while (!this.stopped) {
      const newest = [...this.coldReads.keys()].at(-1);
      if (newest === undefined) break;
      const read = this.coldReads.get(newest);
      this.coldReads.delete(newest);
      await read?.();
      await nextTurn();
    }
    this.drainingColdReads = false;
  }

  /** Runs `fn` after a backoff that doubles with each consecutive failure of
   *  `key`, from RETRY_MIN_MS to RETRY_MAX_MS. At most one timer per key. */
  private retryLater(key: string, fn: () => void): void {
    if (this.stopped) return;
    const r = this.retries.get(key) ?? { delay: RETRY_MIN_MS / 2, timer: null };
    if (r.timer) return;
    r.delay = Math.min(r.delay * 2, RETRY_MAX_MS);
    r.timer = setTimeout(() => {
      r.timer = null;
      if (!this.stopped) fn();
    }, r.delay);
    r.timer.unref();
    this.retries.set(key, r);
  }

  /** Resets `key`'s backoff once a retried operation succeeds. */
  private retrySucceeded(key: string): void {
    const r = this.retries.get(key);
    if (r && !r.timer) this.retries.delete(key);
  }

  /** Watcher `error` (a failed scandir: entries may have been missed): rescan
   *  the sink root, backing off while the rescan itself keeps failing. */
  private rescanWithBackoff(sink: Sink, root: string): void {
    const key = `rescan:${sink}`;
    this.retryLater(key, () => {
      this.scanExisting(sink, root, true)
        .then(() => this.retrySucceeded(key))
        .catch((err: unknown) => {
          console.error(`[tracedeck] rescan after watcher error failed for ${sink} ${root}:`, err);
          this.rescanWithBackoff(sink, root);
        });
    });
  }

  /** Drains every tailer of a hydrated session now. Live appends are small;
   *  large backlogs go through load(), which yields between batches. */
  private pollSession(state: SessionState): void {
    if (state.loading) return; // the load drains to the end itself
    while (this.step(state));
  }

  /** One bounded batch from the session's tailers (each poll returns at most
   *  one chunk, so a multi-GB backlog is never held in one array). Returns
   *  true while unread bytes remain. */
  private step(state: SessionState): boolean {
    if (state.status === "ended") return false;
    if (state.sink === "legacy" && state.legacyTailers) {
      const { events, control } = state.legacyTailers;
      const ev = events.poll();
      // events.poll() has already advanced its cursor: a control read failing
      // now must not drop those lines. Emit them, then rethrow for the retry.
      let ct: TailResult = { lines: [], rewritten: false, more: false };
      let controlErr: unknown = null;
      try {
        ct = control.poll();
      } catch (err) {
        controlErr = err;
      }
      const eventEnvs = ev.lines
        .map((l) => parseLegacyLine(l.text, "events"))
        .filter((x): x is LegacyEnvelope => x !== null);
      const controlEnvs = ct.lines
        .map((l) => parseLegacyLine(l.text, "control"))
        .filter((x): x is LegacyEnvelope => x !== null);
      for (const env of mergeLegacyEnvelopes(eventEnvs, controlEnvs)) {
        const dashEvent = legacyToDashEvent(env);
        if (dashEvent) this.recordAndEmit(state, dashEvent);
      }
      if (controlErr !== null) throw controlErr as Error;
      return ev.more || ct.more;
    }
    if (state.sink === "tracecap" && state.tracecapTailers) {
      const ev = state.tracecapTailers.events.poll();
      for (const line of ev.lines) {
        const rec = parseTracecapLine(line.text);
        if (!rec) continue;
        const dashEvent = tracecapToDashEvent(rec);
        if (dashEvent) this.recordAndEmit(state, dashEvent);
      }
      return ev.more;
    }
    return false;
  }

  private recordAndEmit(state: SessionState, dashEvent: DashEvent): void {
    const r = state.replayThrough;
    const announced = r !== null && dashEvent.seq <= r.seq;
    state.lastSeq = Math.max(state.lastSeq, dashEvent.seq);
    if (state.cwd === null && dashEvent.cwd) state.cwd = dashEvent.cwd;
    if (state.startedAt === null) state.startedAt = dashEvent.ts;
    state.lastTs = dashEvent.ts;
    if (state.agentKind === null) state.agentKind = agentKindOf(dashEvent.raw);
    this.noteRaw(state, dashEvent);
    state.seqIndex.set(dashEvent.seq, dashEvent.raw);
    this.pushHistory(state, dashEvent);
    const isLine = dashEvent.kind === "line" && typeof dashEvent.raw === "object" && dashEvent.raw !== null;
    const raw = dashEvent.raw as Record<string, unknown>;
    const agentId = dashEvent.agent.id;
    // Replayed lines advance the turn too: a session loaded mid-turn must
    // stamp its next live record with the prompt it already holds.
    let turnId = state.liveTurn;
    if (isLine) {
      if (agentId === null) turnId = state.liveTurn = nextTurnId(raw, state.liveTurn);
      else turnId = agentTurnId(state.agentTurns, agentId, raw, state.liveTurn);
    }
    if (announced) return;
    this.emit("event", dashEvent);
    // A transcript line, live: the facsimile view appends it (S3).
    if (isLine) {
      const append: FacsimileAppend = {
        sinkSessionId: this.key(state.sink, state.sessionId),
        records: [toFacsimile({ raw, agentId }, turnId)],
      };
      this.emit("facsimile", append);
    }
  }

  /** Appends to the session's bounded ring (MAX_EVENTS) and prunes the
   *  seqIndex entry for whatever falls out of the window, so history and
   *  seqIndex stay in lockstep — perf-findings.md Finding 2. */
  private pushHistory(state: SessionState, dashEvent: DashEvent): void {
    state.history.push(dashEvent);
    while (state.history.length > MAX_EVENTS) {
      const evicted = state.history.shift();
      if (evicted !== undefined) state.seqIndex.delete(evicted.seq);
    }
  }
}
