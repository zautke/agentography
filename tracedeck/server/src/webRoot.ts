// The built web UI, served from memory. The sink watcher's stat polling keeps
// libuv's 4 file threads saturated over the bind mount, so serveStatic's async
// reads queued behind it: 55 s for the 0.6 MB bundle while /api answered in
// 0.3 s (production, 2026-12-21). The build is ~10 MB and reads in ~100 ms.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Hono } from "hono";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

/** Serves every file under `root`, and index.html for any other page path (the
 *  client router owns those). Unknown /api and /assets paths are a plain 404:
 *  HTML there only hides the error. Register after the API routes. */
export function registerWebRoot(app: Hono, root: string): void {
  const files = new Map<string, { body: Uint8Array<ArrayBuffer>; type: string }>();
  for (const e of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const file = path.join(e.parentPath, e.name);
    const url = `/${path.relative(root, file).split(path.sep).join("/")}`;
    files.set(url, { body: new Uint8Array(readFileSync(file)), type: TYPES[path.extname(file)] ?? "application/octet-stream" });
  }
  const index = files.get("/index.html");
  if (!index) throw new Error(`WEB_ROOT has no index.html: ${root}`);

  app.get("/*", (c) => {
    const url = c.req.path;
    const hit = files.get(url);
    if (!hit && /^\/(api|assets)\//.test(url)) return c.notFound();
    const { body, type } = hit ?? index;
    // Vite puts a content hash in every /assets name; the HTML must be re-read.
    const cache = hit && url.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    return c.body(body, 200, { "content-type": type, "cache-control": cache });
  });
}
