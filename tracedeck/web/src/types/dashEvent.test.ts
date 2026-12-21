import { describe, expect, it } from "vitest";
import { SessionListPayload } from "./dashEvent";

/** A row exactly as tracedeck/server/src/sessions.ts listSessions() sends it. */
const row = (counts: Record<string, unknown>) => ({
  sink: "tracecap", sinks: ["tracecap", "legacy"], sessionId: "s1", status: "idle", lastSeq: 9, lastSeqs: { tracecap: 9, legacy: 4 },
  cwd: null, startedAt: null, lastTs: null, agentKind: null, title: null, slug: null, gitBranch: null, projectId: null, counts,
});

describe("session list wire contract", () => {
  it("accepts a session the server has not indexed yet (null counts)", () => {
    const r = SessionListPayload.safeParse({ protocolV: 1, sessions: [row({ turns: null, steps: null, agents: null, events: 9 })] });
    expect(r.error?.issues).toBeUndefined();
  });

  it("NEGATIVE: still rejects a row without an event count", () => {
    expect(SessionListPayload.safeParse({ protocolV: 1, sessions: [row({ turns: 1, steps: 1, agents: 0 })] }).success).toBe(false);
  });
});
