// Codex P2s on PR #13: facsimile cursors are bound to their source files
// (409 when they change), and a resumed session's newer tailed lines follow
// its stale raw/ snapshot.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerRestRoutes } from "../src/routes.js";
import { SessionRegistry } from "../src/sessions.js";
import type { FacsimilePage, TurnInfo } from "../src/types.js";

const IDLE_MS = 60_000;
const T0 = Date.UTC(2026, 11, 21, 10, 0, 0);
/** tracecap's own envelope ts format: microseconds and an explicit offset. */
const envTs = (ms: number): string => new Date(ms).toISOString().replace("Z", "123+00:00");

function line(uuid: string, kind: "user" | "assistant", ms: number, promptId?: string): Record<string, unknown> {
  return {
    type: kind,
    uuid,
    ...(promptId === undefined ? {} : { promptId }),
    message: { role: kind, content: kind === "user" ? `prompt ${uuid}` : [] },
    timestamp: new Date(ms).toISOString(),
  };
}

const tail = (raw: Record<string, unknown>, seq: number, capturedMs: number): string =>
  JSON.stringify({ v: 1, ts: envTs(capturedMs), seq, session_id: "s", event: raw.type, source: "tail", tail_source: "transcript.jsonl", agent_id: null, raw }) + "\n";

/** Session 1: two turns, captured at T0+0..3 s. */
const FIRST = [line("u1", "user", T0, "p1"), line("a1", "assistant", T0 + 1000), line("u2", "user", T0 + 2000, "p2"), line("a2", "assistant", T0 + 3000)];

describe("facsimile sources (Codex P2, PR #13)", () => {
  let root: string;
  let registry: SessionRegistry;
  let app: Hono;
  const dir = (id: string): string => path.join(root, "tracecap", id);

  function writeFirstSession(id: string): void {
    mkdirSync(dir(id), { recursive: true });
    writeFileSync(path.join(dir(id), "events.jsonl"), FIRST.map((r, i) => tail(r, i + 1, Number(Date.parse(r.timestamp as string)))).join(""));
    const t = new Date(T0 + 4000);
    utimesSync(path.join(dir(id), "events.jsonl"), t, t);
  }

  /** poacher.sweep at SessionEnd: the raw/ snapshot, written at T0+10 s. */
  function snapshot(id: string): void {
    mkdirSync(path.join(dir(id), "raw"), { recursive: true });
    const f = path.join(dir(id), "raw", "transcript.jsonl");
    writeFileSync(f, FIRST.map((r) => JSON.stringify(r)).join("\n") + "\n");
    const t = new Date(T0 + 10_000);
    utimesSync(f, t, t);
  }

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), "tracedeck-fxsrc-"));
    writeFirstSession("switch");
    writeFirstSession("resume");
    vi.spyOn(SessionRegistry.prototype as unknown as { rescanAfterReady: () => void }, "rescanAfterReady").mockImplementation(() => undefined);
    registry = new SessionRegistry(path.join(root, "tracecap"), path.join(root, "legacy-absent"), IDLE_MS);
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

  it("NEG: a cursor issued against events.jsonl is rejected with exactly 409 once raw/ replaces it; page 1 then reads all", async () => {
    const first = await get<FacsimilePage>("/api/sessions/switch/facsimile?limit=2");
    expect(first.body.records.map((r) => r.uuid)).toEqual(["u1", "a1"]);
    expect(first.body.nextCursor).not.toBeNull();
    snapshot("switch");
    const stale = await get<unknown>(`/api/sessions/switch/facsimile?limit=2&cursor=${encodeURIComponent(first.body.nextCursor as string)}`);
    expect(stale).toEqual({ status: 409, body: { error: "stale cursor" } });
    await registry.transcriptIndex("tracecap", "switch");
    const restart = await get<FacsimilePage>("/api/sessions/switch/facsimile");
    expect(restart.status).toBe(200);
    expect(restart.body.records.map((r) => r.uuid)).toEqual(["u1", "a1", "u2", "a2"]);
    expect(restart.body.total).toBe(4);
  });

  it("a resumed session's newer tailed lines follow its raw/ snapshot, deduped by uuid", async () => {
    snapshot("resume");
    // Resume at T0+20 s: two new prompts. The tailer also re-captured a2 after
    // the snapshot was written; uuid dedupe drops it.
    const next = [line("a2", "assistant", T0 + 3000), line("u3", "user", T0 + 20_000, "p3"), line("a3", "assistant", T0 + 21_000), line("u4", "user", T0 + 22_000, "p4"), line("a4", "assistant", T0 + 23_000)];
    appendFileSync(path.join(dir("resume"), "events.jsonl"), next.map((r, i) => tail(r, 5 + i, T0 + 20_000 + i * 1000)).join(""));
    const t = new Date(T0 + 30_000);
    utimesSync(path.join(dir("resume"), "events.jsonl"), t, t);

    const turns = await get<{ turns: TurnInfo[] }>("/api/sessions/resume/turns");
    expect(turns.body.turns.map((x) => [x.turnId, x.stepCount])).toEqual([["p1", 1], ["p2", 1], ["p3", 1], ["p4", 1]]);
    const page = await get<FacsimilePage>("/api/sessions/resume/facsimile");
    expect(page.body.records.map((r) => r.uuid)).toEqual(["u1", "a1", "u2", "a2", "u3", "a3", "u4", "a4"]);
    expect(page.body.records.map((r) => r.turnId)).toEqual(["p1", "p1", "p2", "p2", "p3", "p3", "p4", "p4"]);
    expect(page.body.total).toBe(8);
  });

  // Integration smoke 2026-12-21: page 1 of a 3.7 GB session took 151 s
  // because it waited for the full index.
  it("serves the first page before the index completes (total null), and paging stays consistent once it lands", async () => {
    const internals = registry as unknown as { transcriptIndex: (s: string, id: string) => Promise<unknown> };
    const real = internals.transcriptIndex.bind(registry);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const order: string[] = [];
    let built: Promise<unknown> = Promise.resolve();
    vi.spyOn(internals, "transcriptIndex").mockImplementation((s, id) => {
      built = gate.then(() => real(s, id)).then((ix) => {
        order.push("index");
        return ix;
      });
      return built;
    });
    const first = await get<FacsimilePage>("/api/sessions/switch/facsimile?limit=2");
    order.push("page1");
    expect(first.status).toBe(200);
    expect(first.body.records.map((r) => r.uuid)).toEqual(["u1", "a1"]);
    expect(first.body.total).toBeNull();
    release();
    await built;
    expect(order).toEqual(["page1", "index"]);
    // The cursor issued before the index landed still continues exactly.
    const second = await get<FacsimilePage>(`/api/sessions/switch/facsimile?limit=2&cursor=${encodeURIComponent(first.body.nextCursor as string)}`);
    expect(second.status).toBe(200);
    expect(second.body.records.map((r) => r.uuid)).toEqual(["u2", "a2"]);
    expect(second.body.records.map((r) => r.turnId)).toEqual(["p2", "p2"]);
    expect(second.body.total).toBe(4);
  });

  it("dedupes an overlap longer than any fixed window: a transcript first tailed in one late batch (Codex P2, PR #10)", async () => {
    const n = 2500;
    const rows = Array.from({ length: n }, (_, i) => line(`k${i}`, i === 0 ? "user" : "assistant", T0, i === 0 ? "p1" : undefined));
    mkdirSync(path.join(dir("switch"), "raw"), { recursive: true });
    const snap = path.join(dir("switch"), "raw", "transcript.jsonl");
    writeFileSync(snap, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    utimesSync(snap, new Date(T0), new Date(T0));
    writeFileSync(path.join(dir("switch"), "events.jsonl"), [...rows, line("new", "assistant", T0)].map((r, i) => tail(r, i + 1, T0 + 5000)).join(""));
    const ix = await registry.transcriptIndex("tracecap", "switch");
    expect([ix?.total, ix?.steps]).toEqual([n + 1, n]);
    const page = await get<FacsimilePage>("/api/sessions/switch/facsimile?limit=2000");
    const rest = await get<FacsimilePage>(`/api/sessions/switch/facsimile?limit=2000&cursor=${encodeURIComponent(page.body.nextCursor as string)}`);
    expect([page.body.records.length + rest.body.records.length, rest.body.records.at(-1)?.uuid]).toEqual([n + 1, "new"]);
  });

  it("does not repeat a subagent line that its raw/ copy already holds (Codex P2, PR #13)", async () => {
    snapshot("resume");
    const sub = { ...line("s1", "assistant", T0 + 12_000), isSidechain: true, agentId: "x" };
    mkdirSync(path.join(dir("resume"), "raw", "subagents"), { recursive: true });
    writeFileSync(path.join(dir("resume"), "raw", "subagents", "agent-x.jsonl"), JSON.stringify(sub) + "\n");
    // Captured after the main transcript's last write (T0+10 s), before the sweep.
    const env = JSON.parse(tail(sub, 5, T0 + 12_000)) as Record<string, unknown>;
    appendFileSync(path.join(dir("resume"), "events.jsonl"), JSON.stringify({ ...env, agent_id: "x" }) + "\n");
    const t = new Date(T0 + 30_000);
    utimesSync(path.join(dir("resume"), "events.jsonl"), t, t);
    const page = await get<FacsimilePage>("/api/sessions/resume/facsimile");
    expect(page.body.records.map((r) => r.uuid)).toEqual(["u1", "a1", "u2", "a2", "s1"]);
  });

  it("carries a subagent's turn to its later records, across pages, and not into the next file (Codex P2, PR #13)", async () => {
    snapshot("switch");
    const sub = (uuid: string, kind: "user" | "assistant", ms: number, promptId?: string): string => JSON.stringify({ ...line(uuid, kind, ms, promptId), isSidechain: true }) + "\n";
    mkdirSync(path.join(dir("switch"), "raw", "subagents"), { recursive: true });
    writeFileSync(path.join(dir("switch"), "raw", "subagents", "agent-a.jsonl"), sub("x1", "user", T0, "p1") + sub("x2", "assistant", T0 + 1) + sub("x3", "assistant", T0 + 2));
    writeFileSync(path.join(dir("switch"), "raw", "subagents", "agent-b.jsonl"), sub("y1", "assistant", T0 + 3));
    const seen: [string | null, string | null][] = [];
    let cursor: string | null = "";
    while (cursor !== null) {
      const res: { body: FacsimilePage } = await get<FacsimilePage>(`/api/sessions/switch/facsimile?limit=1&cursor=${encodeURIComponent(cursor)}`);
      seen.push(...res.body.records.map((r): [string | null, string | null] => [r.uuid, r.turnId]));
      cursor = res.body.nextCursor;
    }
    expect(seen.slice(4)).toEqual([["x1", "p1"], ["x2", "p1"], ["x3", "p1"], ["y1", null]]);
  });

  it("keeps a tailed subagent on its own turn after the root moves on, in pages and live (Codex P2, PR #10)", async () => {
    const env = (raw: Record<string, unknown>, seq: number, agent: string | null): string => JSON.stringify({ ...(JSON.parse(tail(raw, seq, T0 + seq * 1000)) as object), agent_id: agent }) + "\n";
    const side = (uuid: string, kind: "user" | "assistant", promptId?: string) => ({ ...line(uuid, kind, T0, promptId), isSidechain: true });
    mkdirSync(dir("bg"), { recursive: true });
    const file = path.join(dir("bg"), "events.jsonl");
    writeFileSync(file, [env(line("u1", "user", T0, "p1"), 1, null), env(side("x1", "user", "p1"), 2, "A"), env(line("u2", "user", T0, "p2"), 3, null), env(side("x2", "assistant"), 4, "A"), env(side("y1", "assistant"), 5, "B")].join(""));
    const reg = new SessionRegistry(path.join(root, "tracecap"), path.join(root, "legacy-absent"), IDLE_MS);
    await reg.start();
    try {
      const got: [string | null, string | null][] = [];
      let cursor: string | null = null;
      do {
        const p = (await reg.facsimile("tracecap", "bg", cursor, 1)) as FacsimilePage;
        got.push(...p.records.map((r): [string | null, string | null] => [r.uuid, r.turnId]));
        cursor = p.nextCursor;
      } while (cursor !== null);
      expect(got).toEqual([["u1", "p1"], ["x1", "p1"], ["u2", "p2"], ["x2", "p1"], ["y1", "p2"]]);

      await reg.fullHistory("tracecap", "bg");
      const live: (string | null)[] = [];
      reg.on("facsimile", (x: { records: { turnId: string | null }[] }) => live.push(...x.records.map((r) => r.turnId)));
      appendFileSync(file, env(side("x3", "assistant"), 6, "A"));
      (reg as unknown as { handleFileChanged: (s: string, i: string, f: string) => void }).handleFileChanged("tracecap", "bg", "events.jsonl");
      await vi.waitFor(() => expect(live).toEqual(["p1"]));
    } finally {
      await reg.stop();
    }
  });

  it("NEG: a cursor into a snapshot that was overwritten in place gets 409; an ordinary append keeps its cursor", async () => {
    const page = (id: string, c: string) => get<FacsimilePage>(`/api/sessions/${id}/facsimile?limit=2&cursor=${encodeURIComponent(c)}`);
    snapshot("resume");
    const snap = await page("resume", "");
    writeFileSync(path.join(dir("resume"), "raw", "transcript.jsonl"), JSON.stringify(FIRST[0]) + "\n"); // same inode, shorter
    expect((await page("resume", snap.body.nextCursor as string)).status).toBe(409);

    const live = await page("switch", "");
    appendFileSync(path.join(dir("switch"), "events.jsonl"), tail(line("u3", "user", T0 + 5000, "p3"), 5, T0 + 5000));
    expect((await page("switch", live.body.nextCursor as string)).body.records.map((r) => r.uuid)).toEqual(["u2", "a2"]);
    writeFileSync(path.join(dir("switch"), "events.jsonl"), "{}\n"); // truncated in place
    expect((await page("switch", live.body.nextCursor as string)).status).toBe(409);
  });

  it("NEG: malformed content entries fail neither the page nor the turn index (Codex P2, PR #10)", async () => {
    const bad = (uuid: string, content: unknown) => ({ type: "user", uuid, message: { role: "user", content }, timestamp: new Date(T0).toISOString() });
    const rows = [bad("b1", [null]), bad("b2", [7, "x"]), bad("b3", [null, { type: "text", text: "real prompt" }])];
    appendFileSync(path.join(dir("switch"), "events.jsonl"), rows.map((r, i) => tail(r, 5 + i, T0 + 5000)).join(""));
    const page = await get<FacsimilePage>("/api/sessions/switch/facsimile");
    expect([page.status, page.body.records.map((r) => r.uuid)]).toEqual([200, ["u1", "a1", "u2", "a2", "b1", "b2", "b3"]]);
    const turns = await get<{ turns: TurnInfo[] }>("/api/sessions/switch/turns");
    expect([turns.status, turns.body.turns.at(-1)?.prompt]).toEqual([200, "real prompt"]);
  });

  it("stamps the first live record after a load with the turn the replay ended in (Codex P2, PR #13)", async () => {
    await registry.fullHistory("tracecap", "switch"); // replays p1, p2 without emitting
    const seen: { uuid: string | null; turnId: string | null }[] = [];
    registry.on("facsimile", (a: { records: { uuid: string | null; turnId: string | null }[] }) => seen.push(...a.records.map((r) => ({ uuid: r.uuid, turnId: r.turnId }))));
    appendFileSync(path.join(dir("switch"), "events.jsonl"), tail(line("a3", "assistant", T0 + 5000), 5, T0 + 5000));
    (registry as unknown as { handleFileChanged: (s: string, i: string, f: string) => void }).handleFileChanged("tracecap", "switch", "events.jsonl");
    await vi.waitFor(() => expect(seen).toEqual([{ uuid: "a3", turnId: "p2" }]));
  });

  it("lists a session that never had an event as idle, not live", async () => {
    mkdirSync(path.join(root, "empty", "never"), { recursive: true });
    const reg = new SessionRegistry(path.join(root, "empty"), path.join(root, "legacy-absent"), IDLE_MS);
    await reg.start();
    try {
      expect(reg.listSessions().map((s) => [s.lastTs, s.status])).toEqual([[null, "idle"]]);
    } finally {
      await reg.stop();
    }
  });

  it("announces a session list change when a quiet session turns idle, and only then (Codex P2, PR #13)", async () => {
    const IDLE = 300;
    const reg = new SessionRegistry(path.join(root, "idle"), path.join(root, "legacy-absent"), IDLE);
    mkdirSync(path.join(root, "idle", "q"), { recursive: true });
    writeFileSync(path.join(root, "idle", "q", "events.jsonl"), tail(line("u1", "user", Date.now(), "p1"), 1, Date.now()));
    await reg.start();
    try {
      const statuses: string[] = [];
      reg.on("session-list-changed", () => statuses.push(reg.listSessions()[0]?.status ?? "none"));
      expect(reg.listSessions()[0]?.status).toBe("live");
      await vi.waitFor(() => expect(statuses).toContain("idle"), { timeout: 3000 });
      await new Promise((r) => setTimeout(r, IDLE * 3));
      expect(statuses.filter((s) => s === "idle")).toHaveLength(1);
    } finally {
      await reg.stop();
    }
  });

  it("pages across the snapshot/tail seam with a fresh cursor, skipping nothing", async () => {
    snapshot("resume");
    appendFileSync(path.join(dir("resume"), "events.jsonl"), tail(line("u3", "user", T0 + 20_000, "p3"), 5, T0 + 20_000));
    const t = new Date(T0 + 30_000);
    utimesSync(path.join(dir("resume"), "events.jsonl"), t, t);
    const seen: (string | null)[] = [];
    let cursor: string | null = "";
    while (cursor !== null) {
      const res: { status: number; body: FacsimilePage } = await get<FacsimilePage>(`/api/sessions/resume/facsimile?limit=3&cursor=${encodeURIComponent(cursor)}`);
      expect(res.status).toBe(200);
      seen.push(...res.body.records.map((r) => r.uuid));
      cursor = res.body.nextCursor;
    }
    expect(seen).toEqual(["u1", "a1", "u2", "a2", "u3"]);
  });
});
