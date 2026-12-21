// S1-S5 REST contract tests against the real registry and small fixtures.
// Negative tests (bad id -> 404, bad cursor/limit -> 400) PASS only on exactly
// that failure.
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerRestRoutes } from "../src/routes.js";
import { SessionRegistry } from "../src/sessions.js";
import type { FacsimileAppend, FacsimilePage, ProjectInfo, SessionInfo, TurnInfo } from "../src/types.js";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const LEGACY_ID = "1b0a5c72-6a22-4d88-80a1-1bcf752c0026";
const IDLE_MS = 60_000;

describe("REST routes — projects, turns, facsimile, one row per session", () => {
  let root: string;
  let registry: SessionRegistry;
  let app: Hono;

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), "tracedeck-routes-"));
    cpSync(path.join(FIXTURES, "tracecap", "fx-session"), path.join(root, "tracecap", "fx-session"), { recursive: true });
    cpSync(path.join(FIXTURES, "legacy", LEGACY_ID), path.join(root, "legacy", LEGACY_ID), { recursive: true });
    // The same session id in both sinks (dual run).
    mkdirSync(path.join(root, "tracecap", LEGACY_ID), { recursive: true });
    writeFileSync(
      path.join(root, "tracecap", LEGACY_ID, "events.jsonl"),
      JSON.stringify({ v: 1, ts: new Date().toISOString(), seq: 1, session_id: LEGACY_ID, event: "SessionStart", cwd: "C:\\other", source: "hook", raw: {} }) + "\n",
    );
    vi.spyOn(SessionRegistry.prototype as unknown as { rescanAfterReady: () => void }, "rescanAfterReady").mockImplementation(() => undefined);
    registry = new SessionRegistry(path.join(root, "tracecap"), path.join(root, "legacy"), IDLE_MS);
    await registry.start();
    await Promise.all((registry as unknown as { watchers: { close: () => Promise<void> }[] }).watchers.map((w) => w.close()));
    app = new Hono();
    registerRestRoutes(app, registry);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await registry.stop();
    rmSync(root, { recursive: true, force: true });
  });

  const get = async <T>(url: string): Promise<{ status: number; body: T }> => {
    const res = await app.request(url);
    return { status: res.status, body: (await res.json()) as T };
  };

  it("S5: lists one row per sessionId with every sink as a badge, tracecap primary", async () => {
    const { body } = await get<{ sessions: SessionInfo[] }>("/api/sessions");
    const rows = body.sessions.filter((s) => s.sessionId === LEGACY_ID);
    expect(rows.length).toBe(1);
    expect(rows[0]?.sinks).toEqual(["tracecap", "legacy"]);
    expect(rows[0]?.sink).toBe("tracecap");
    // seq is per sink: both cursors are listed, neither overwrites the other.
    expect(rows[0]?.lastSeqs.tracecap).toBe(1);
    expect(rows[0]?.lastSeqs.legacy).toBeGreaterThan(1);
    expect(body.sessions.length).toBe(2);
  });

  it("S4: SessionInfo carries title, slug, gitBranch, projectId, counts and an idle/live status", async () => {
    await get("/api/sessions/fx-session/turns"); // builds the transcript index
    const { body } = await get<{ sessions: SessionInfo[] }>("/api/sessions");
    const fx = body.sessions.find((s) => s.sessionId === "fx-session");
    expect(fx).toMatchObject({
      title: "Fixture title",
      slug: "fluffy-cat",
      gitBranch: "feat/x",
      projectId: "c:/proj",
      status: "idle", // fixture written 2026-12-21T10:00Z, older than IDLE_MS
      counts: { turns: 2, steps: 4, agents: 1, events: 2 },
    });
    const dual = body.sessions.find((s) => s.sessionId === LEGACY_ID);
    expect(dual?.status).toBe("live"); // its tracecap line was written just now
  });

  it("S4: before the index is built, the title falls back to the first prompt", async () => {
    const { body } = await get<{ sessions: SessionInfo[] }>("/api/sessions");
    const fx = body.sessions.find((s) => s.sessionId === "fx-session");
    expect(fx?.title).toBe("Build the thing");
    expect(fx?.counts.turns).toBeNull();
  });

  it("S1: groups sessions into projects, folding .worktrees/* into the parent repo", async () => {
    const { body } = await get<{ projects: ProjectInfo[] }>("/api/projects");
    const proj = body.projects.find((p) => p.id === "c:/proj");
    expect(proj).toMatchObject({ name: "proj", root: "c:/proj", sessionCount: 1 });
    expect(proj?.lastTs).not.toBeNull();
  });

  it("S2: one turn per user prompt; meta, tool results and compact summaries open none", async () => {
    const { status, body } = await get<{ turns: TurnInfo[] }>("/api/sessions/fx-session/turns");
    expect(status).toBe(200);
    expect(body.turns).toEqual([
      { turnId: "p1", index: 0, prompt: "Build the thing", startTs: "2026-12-21T10:00:00.000Z", endTs: "2026-12-21T10:00:06.000Z", stepCount: 2, traceId: null },
      { turnId: "p2", index: 1, prompt: "Now test it", startTs: "2026-12-21T10:00:07.000Z", endTs: "2026-12-21T10:00:08.000Z", stepCount: 1, traceId: null },
    ]);
  });

  it("S3: pages the whole transcript plus subagents, with turn ids carried across pages", async () => {
    const all: FacsimilePage["records"] = [];
    let cursor: string | null = "";
    let pages = 0;
    let total: number | null = -1;
    await registry.transcriptIndex("tracecap", "fx-session"); // total is null until the index lands
    const page = async (c: string): Promise<FacsimilePage> => {
      const res = await get<FacsimilePage>(`/api/sessions/fx-session/facsimile?limit=4&cursor=${encodeURIComponent(c)}`);
      expect(res.status).toBe(200);
      return res.body;
    };
    while (cursor !== null) {
      const body: FacsimilePage = await page(cursor);
      all.push(...body.records);
      total = body.total;
      cursor = body.nextCursor;
      pages++;
    }
    expect(total).toBe(13);
    expect(all.length).toBe(13);
    expect(pages).toBeGreaterThanOrEqual(4);
    expect(all.map((r) => r.uuid)).toEqual([null, "u1", "u1m", "a1", "u2", "a2", "s1", "u3", "u4", "a3", null, "x1", "x2"]);
    expect(all.map((r) => r.turnId)).toEqual([null, "p1", "p1", "p1", "p1", "p1", "p1", "p1", "p2", "p2", "p2", "p1", "p1"]);
    expect(all.map((r) => r.role)).toEqual(["meta", "user", "meta", "assistant", "user", "assistant", "system", "user", "user", "assistant", "meta", "user", "assistant"]);
    const boundary = all.find((r) => r.uuid === "s1");
    expect(boundary?.logicalParentUuid).toBe("a2");
    const sub = all.filter((r) => r.agentId === "sub1");
    expect(sub.map((r) => r.isSidechain)).toEqual([true, true]);
    // raw is the verbatim line object.
    expect(all[1]?.raw).toMatchObject({ uuid: "u1", gitBranch: "feat/x", message: { content: "Build the thing" } });
  });

  it("S3: falls back to transcript lines tailed into events.jsonl when there is no raw/ copy", async () => {
    await registry.transcriptIndex("tracecap", LEGACY_ID);
    await registry.transcriptIndex("legacy", LEGACY_ID);
    const { body } = await get<FacsimilePage>(`/api/sessions/${LEGACY_ID}/facsimile?sink=tracecap`);
    expect(body).toEqual({ records: [], nextCursor: null, total: 0 }); // only a hook line
    const legacy = await get<FacsimilePage>(`/api/sessions/${LEGACY_ID}/facsimile?sink=legacy&limit=2000`);
    expect(legacy.status).toBe(200);
    expect(legacy.body.records.length).toBe(legacy.body.total);
    expect(legacy.body.total).toBeGreaterThan(0);
  });

  it("S3: emits a live `facsimile` append for a new transcript line", async () => {
    await registry.fullHistory("tracecap", LEGACY_ID);
    const seen: FacsimileAppend[] = [];
    registry.on("facsimile", (f: FacsimileAppend) => seen.push(f));
    const prompt = { parentUuid: null, isSidechain: false, promptId: "live-p", type: "user", message: { role: "user", content: "live prompt" }, uuid: "lu1", timestamp: new Date().toISOString() };
    appendFileSync(
      path.join(root, "tracecap", LEGACY_ID, "events.jsonl"),
      JSON.stringify({ v: 1, ts: new Date().toISOString(), seq: 2, session_id: LEGACY_ID, event: "user", source: "tail", tail_source: "transcript.jsonl", tail_lineno: 1, agent_id: null, raw: prompt }) + "\n",
    );
    (registry as unknown as { handleFileChanged: (s: string, i: string, f: string) => void }).handleFileChanged("tracecap", LEGACY_ID, "events.jsonl");
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toEqual([
      { sinkSessionId: `tracecap:${LEGACY_ID}`, records: [expect.objectContaining({ uuid: "lu1", turnId: "live-p", role: "user", agentId: null, raw: prompt })] },
    ]);
  });

  // Negative tests: PASS = exactly the declared failure.
  it("NEG: unknown session id -> 404 on turns and facsimile", async () => {
    expect((await get("/api/sessions/no-such-session/turns")).status).toBe(404);
    expect((await get("/api/sessions/no-such-session/facsimile")).status).toBe(404);
  });

  it("NEG: malformed cursor -> 400", async () => {
    const res = await get<{ error: string }>("/api/sessions/fx-session/facsimile?cursor=not-a-cursor");
    expect(res).toEqual({ status: 400, body: { error: "bad cursor" } });
  });

  it("NEG: out-of-range limit -> 400", async () => {
    expect((await get("/api/sessions/fx-session/facsimile?limit=0")).status).toBe(400);
    expect((await get("/api/sessions/fx-session/facsimile?limit=abc")).status).toBe(400);
  });

  it("NEG: /api/projects has no per-id route; an unknown path is 404", async () => {
    expect((await app.request("/api/projects/nope")).status).toBe(404);
  });
});
