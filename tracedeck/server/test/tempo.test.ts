// S6: turn -> Tempo trace join, against a stubbed Tempo search API.
import { describe, expect, it } from "vitest";
import { joinTraceIds } from "../src/tempo.js";
import type { TurnInfo } from "../src/types.js";

const turn = (turnId: string, startTs: string, endTs: string): TurnInfo => ({ turnId, index: 0, prompt: "", startTs, endTs, stepCount: 0, traceId: null });
const turns = [turn("p1", "2026-12-21T10:00:00.000Z", "2026-12-21T10:00:30.000Z"), turn("p2", "2026-12-21T10:01:00.000Z", "2026-12-21T10:01:20.000Z")];
const nanos = (iso: string): string => (BigInt(Date.parse(iso)) * 1_000_000n).toString();

function stub(body: unknown, ok = true): { fetchFn: typeof fetch; urls: string[] } {
  const urls: string[] = [];
  const fetchFn = ((url: string) => {
    urls.push(url);
    return Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);
  }) as unknown as typeof fetch;
  return { fetchFn, urls };
}

describe("joinTraceIds (S6)", () => {
  it("gives each turn the interaction trace that starts in its window", async () => {
    const { fetchFn, urls } = stub({
      traces: [
        { traceID: "t2", startTimeUnixNano: nanos("2026-12-21T10:01:00.040Z") },
        { traceID: "t1", startTimeUnixNano: nanos("2026-12-21T09:59:59.900Z") },
      ],
    });
    const out = await joinTraceIds("http://tempo.test/", "fx-session", turns, fetchFn);
    expect(out.map((t) => t.traceId)).toEqual(["t1", "t2"]);
    expect(decodeURIComponent(urls[0] as string)).toContain('{ name = "claude_code.interaction" && span.session.id = "fx-session" }');
    expect(turns.map((t) => t.traceId)).toEqual([null, null]); // input not mutated
  });

  it("NEG: Tempo unreachable -> every traceId stays null", async () => {
    const fetchFn = (() => Promise.reject(new Error("ECONNREFUSED"))) as unknown as typeof fetch;
    expect((await joinTraceIds("http://tempo.test", "fx-session", turns, fetchFn)).map((t) => t.traceId)).toEqual([null, null]);
  });

  it("NEG: Tempo error status -> every traceId stays null", async () => {
    const { fetchFn } = stub({ error: "boom" }, false);
    expect((await joinTraceIds("http://tempo.test", "fx-session", turns, fetchFn)).map((t) => t.traceId)).toEqual([null, null]);
  });

  it("NEG: a session id that could break the TraceQL literal is never sent", async () => {
    const { fetchFn, urls } = stub({ traces: [] });
    await joinTraceIds("http://tempo.test", 'x" || true', turns, fetchFn);
    expect(urls).toEqual([]);
  });
});
