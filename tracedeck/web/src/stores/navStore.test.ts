import { afterEach, describe, expect, it, vi } from "vitest";
import { TURNS_REFRESH_MS, appendLive, ensureFacsimile, faxOf, navStore } from "./navStore";

const rec = (uuid: string) => ({ uuid, type: "assistant", turnId: "t1", raw: { type: "assistant", message: { content: [] } } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("facsimile load retry (Codex P2, navStore)", () => {
  it("fails once, retries, loads the records and flushes buffered live appends after them", async () => {
    const key = "tracecap:retry-1";
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ records: [rec("a"), rec("b")], nextCursor: null, total: 2 })));
    vi.stubGlobal("fetch", fetchMock);

    await ensureFacsimile(key);
    expect(faxOf(key).error).toBe("boom");
    expect(faxOf(key).records).toHaveLength(0);

    appendLive(key, [rec("live-1")]); // arrives while the backlog is incomplete: buffered
    expect(faxOf(key).records).toHaveLength(0);

    await ensureFacsimile(key); // the Retry action
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(faxOf(key).error).toBeNull();
    expect(faxOf(key).done).toBe(true);
    expect(faxOf(key).records.map((r) => r.uuid)).toEqual(["a", "b", "live-1"]);
  });

  it("NEGATIVE: a failing retry keeps the error and loads nothing", async () => {
    const key = "tracecap:retry-2";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("still down")));
    await ensureFacsimile(key);
    await ensureFacsimile(key);
    expect(faxOf(key).error).toBe("still down");
    expect(faxOf(key).records).toHaveLength(0);
  });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("stale cursor (HTTP 409) restarts paging", () => {
  it("page 1 loads, page 2 gets 409, paging restarts from page 1 and completes with no duplicate uuids", async () => {
    const key = "tracecap:stale-1";
    let stale = true; // the source changes once, after page 1 was served
    const fetchMock = vi.fn((url: string) => {
      const cursor = new URL(url, "http://x").searchParams.get("cursor");
      if (cursor === null) return Promise.resolve(json({ records: [rec("a"), rec("b")], nextCursor: stale ? "old-2" : "new-2", total: 4 }));
      if (cursor === "old-2") {
        stale = false;
        return Promise.resolve(json({ error: "stale cursor" }, 409));
      }
      return Promise.resolve(json({ records: [rec("c"), rec("d")], nextCursor: null, total: 4 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    appendLive(key, [rec("d"), rec("live-1")]); // buffered; "d" also arrives in the reloaded backlog

    await ensureFacsimile(key);

    const uuids = faxOf(key).records.map((r) => r.uuid);
    expect(uuids).toEqual(["a", "b", "c", "d", "live-1"]);
    expect(new Set(uuids).size).toBe(uuids.length);
    expect(faxOf(key).error).toBeNull();
    expect(faxOf(key).done).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(4); // p1, p2 (409), p1, p2
  });

  it("NEGATIVE: a 500 still ends in the Retry error state, with no restart", async () => {
    const key = "tracecap:stale-2";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ records: [rec("a")], nextCursor: "c2", total: 2 }))
      .mockResolvedValueOnce(json({ error: "boom" }, 500));
    vi.stubGlobal("fetch", fetchMock);
    await ensureFacsimile(key);
    expect(faxOf(key).error).toMatch(/500/);
    expect(faxOf(key).records.map((r) => r.uuid)).toEqual(["a"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
describe("live turn index (Codex P2, PR #14)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("re-reads the turns after live records arrive: one request per burst, none while quiet", async () => {
    vi.useFakeTimers();
    const key = "tracecap:turns-1";
    const turn = (i: number) => ({ turnId: `t${i}`, index: i, stepCount: 1 });
    let count = 1;
    const fetchMock = vi.fn((url: string) => Promise.resolve(json({ turns: Array.from({ length: url.includes("/turns") ? count : 0 }, (_, i) => turn(i)) })));
    vi.stubGlobal("fetch", fetchMock);

    count = 2;
    for (let i = 0; i < 5; i++) appendLive(key, [rec(`r${i}`)]);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(TURNS_REFRESH_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(navStore.getState().turns.get(key)).toHaveLength(2);

    // Nothing new: no polling.
    await vi.advanceTimersByTimeAsync(TURNS_REFRESH_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    count = 3;
    appendLive(key, [rec("r9")]);
    await vi.advanceTimersByTimeAsync(TURNS_REFRESH_MS);
    expect(navStore.getState().turns.get(key)).toHaveLength(3);
  });
});