import { describe, expect, it } from "vitest";
import { buildPath, parseRoute, UNKNOWN_PROJECT } from "./route";

describe("route parse/build", () => {
  it("round-trips a full session URL", () => {
    const path = buildPath({ project: "agentography", sinkSession: "tracecap:abc", turn: "t-1", step: "u-9", lens: "lanes", tab: "raw" });
    expect(path).toBe("/p/agentography/s/tracecap%3Aabc/t/t-1?step=u-9&lens=lanes&tab=raw");
    const [p, q] = path.split("?");
    const r = parseRoute(p!, `?${q}`);
    expect(r).toEqual({
      ok: true,
      state: { page: "session", project: "agentography", sinkSession: "tracecap:abc", turn: "t-1", step: "u-9", lens: "lanes", tab: "raw" },
    });
  });

  it("defaults the lens to transcript and omits it from the URL", () => {
    expect(buildPath({ project: "p", sinkSession: "legacy:x", lens: "transcript" })).toBe("/p/p/s/legacy%3Ax");
    const r = parseRoute("/p/p/s/legacy%3Ax", "?lens=bogus");
    expect(r.ok && r.state.lens).toBe("transcript");
  });

  it("parses home, grafana and project pages", () => {
    expect(parseRoute("/").ok && (parseRoute("/") as { state: { page: string } }).state.page).toBe("home");
    expect((parseRoute("/grafana") as { state: { page: string } }).state.page).toBe("grafana");
    expect((parseRoute("/p/foo%2Fbar") as { state: { project: string } }).state.project).toBe("foo/bar");
  });

  it("redirects old /session/:key links into the new tree", () => {
    expect(parseRoute("/session/tracecap%3Aabc")).toEqual({
      ok: false,
      redirect: `/p/${UNKNOWN_PROJECT}/s/tracecap%3Aabc`,
    });
  });

  // Negative tests: PASS = exactly a redirect to "/", never a throw.
  it("NEGATIVE: unknown route redirects home", () => {
    expect(parseRoute("/nope/at/all")).toEqual({ ok: false, redirect: "/" });
    expect(parseRoute("/p/x/s")).toEqual({ ok: false, redirect: "/" });
    expect(parseRoute("/p/x/s/y/t")).toEqual({ ok: false, redirect: "/" });
  });

  it("NEGATIVE: malformed percent-encoding redirects home", () => {
    expect(parseRoute("/p/%E0%A4%A/s/x")).toEqual({ ok: false, redirect: "/" });
  });
});
