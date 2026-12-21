import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerWebRoot } from "../src/webRoot.js";

describe("registerWebRoot", () => {
  let root: string;
  let app: Hono;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "tracedeck-web-"));
    mkdirSync(path.join(root, "assets"));
    writeFileSync(path.join(root, "index.html"), "<html>app</html>");
    writeFileSync(path.join(root, "assets", "index-abc.js"), "export {}");
    app = new Hono();
    app.get("/api/known", (c) => c.text("api"));
    registerWebRoot(app, root);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("serves files with their type, from memory (no disk read per request)", async () => {
    rmSync(path.join(root, "assets"), { recursive: true });
    const js = await app.request("/assets/index-abc.js");
    expect([js.status, js.headers.get("content-type"), await js.text()]).toEqual([200, "text/javascript; charset=utf-8", "export {}"]);
    expect(js.headers.get("cache-control")).toContain("immutable");
  });

  it("serves index.html, never cached, for / and client routes, and leaves the API alone", async () => {
    for (const url of ["/", "/p/c%3A%2Fdev/s/tracecap%3Aabc"]) {
      const res = await app.request(url);
      expect([res.status, res.headers.get("cache-control"), await res.text()]).toEqual([200, "no-cache", "<html>app</html>"]);
    }
    expect(await (await app.request("/api/known")).text()).toBe("api");
  });

  it("NEGATIVE: unknown /api and /assets paths, and paths outside the root, never return a file or the app", async () => {
    expect((await app.request("/api/nope")).status).toBe(404);
    expect((await app.request("/assets/gone.js")).status).toBe(404);
    expect(await (await app.request("/%2e%2e/%2e%2e/package.json")).text()).toBe("<html>app</html>");
    expect(() => registerWebRoot(new Hono(), path.join(root, "assets"))).toThrow("no index.html");
  });
});
