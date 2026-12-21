import { afterEach, describe, expect, it, vi } from "vitest";
import { appendLive, ensureFacsimile, faxOf } from "./navStore";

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
