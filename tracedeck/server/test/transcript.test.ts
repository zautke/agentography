import { describe, expect, it } from "vitest";
import { decodeCursor, emptyIndex, encodeCursor, indexLine } from "../src/transcript.js";

const prompt = (promptId: string, content: string): Record<string, unknown> => ({ type: "user", promptId, uuid: `u-${promptId}`, message: { role: "user", content }, timestamp: "2026-12-21T10:00:00.000Z" });

describe("transcript index", () => {
  it("opens a turn for an injected <command-name> prompt but never takes it as the title", () => {
    const ix = emptyIndex();
    indexLine(ix, { raw: prompt("p1", "<command-name>/model</command-name>"), agentId: null }, true);
    indexLine(ix, { raw: prompt("p2", "Real prompt"), agentId: null }, true);
    expect(ix.turns.map((t) => t.turnId)).toEqual(["p1", "p2"]);
    expect(ix.firstPrompt).toBe("Real prompt");
  });

  it("round-trips a cursor; NEG: rejects negative offsets and junk", () => {
    expect(decodeCursor(encodeCursor({ f: 1, o: 42, t: "p1" }))).toEqual({ f: 1, o: 42, t: "p1" });
    expect(decodeCursor(encodeCursor({ f: 0, o: -1, t: null }))).toBeNull();
    expect(decodeCursor("%%%")).toBeNull();
  });
});
