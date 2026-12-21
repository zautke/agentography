// INC-2026-12-008 live probe: once the boot scan finished and the watchers
// started, a legacy sink file the container user could not open (EACCES)
// threw inside a chokidar handler and killed the process. A handler failure
// must be logged and the watcher must keep running.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import chokidar from "chokidar";
import { watchSinkRoot } from "../src/watcher.js";

// chokidar polls every 2 s here and each test waits up to 10 s for its events;
// vitest's 5 s default timed the first test out under a parallel run (5017 ms).
describe("watchSinkRoot", { timeout: 20_000 }, () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "tracedeck-watch-"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it("logs a throwing handler instead of crashing, and keeps delivering events", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const files: string[] = [];
    let ready!: () => void;
    const isReady = new Promise<void>((r) => (ready = r));
    const watcher = watchSinkRoot("legacy", root, {
      onSessionAdded: () => undefined,
      onSessionRemoved: () => undefined,
      onFileChanged: (_id, file) => {
        files.push(file);
        throw Object.assign(new Error("EACCES: permission denied, open"), { code: "EACCES" });
      },
      onReady: () => ready(),
    });
    try {
      await isReady;
      mkdirSync(path.join(root, "s1"));
      writeFileSync(path.join(root, "s1", "events.jsonl"), "{}\n");
      writeFileSync(path.join(root, "s1", "control.jsonl"), "{}\n");
      for (let i = 0; i < 100 && files.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
      expect(files.sort()).toEqual(["control.jsonl", "events.jsonl"]);
      expect(errors).toHaveBeenCalled();
    } finally {
      await watcher.close();
    }
  });

  // S7, INC-2026-12-013 (j): chokidar emitted an 'error' (scandir ENOMEM over
  // the bind mount) with no listener, which throws and killed tracedeck-app 10
  // times on 2026-12-20. The injected error must be logged and handed to
  // onError, and the watcher must keep delivering events.
  it("survives an injected watcher error (ENOMEM scandir) and keeps delivering events", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const errors: unknown[] = [];
    const added: string[] = [];
    let ready!: () => void;
    const isReady = new Promise<void>((r) => (ready = r));
    const watcher = watchSinkRoot("legacy", root, {
      onSessionAdded: (id) => added.push(id),
      onSessionRemoved: () => undefined,
      onFileChanged: () => undefined,
      onReady: () => ready(),
      onError: (err) => errors.push(err),
    });
    const enomem = Object.assign(new Error("ENOMEM: not enough memory, scandir '/traces/legacy/x'"), { code: "ENOMEM" });
    try {
      await isReady;
      expect(() => watcher.emit("error", enomem)).not.toThrow();
      expect(errors).toEqual([enomem]);
      mkdirSync(path.join(root, "after-error"));
      for (let i = 0; i < 100 && added.length < 1; i++) await new Promise((r) => setTimeout(r, 100));
      expect(added).toEqual(["after-error"]);
    } finally {
      await watcher.close();
    }
  });

  // Negative control (PASS = exactly the declared failure): a chokidar watcher
  // with no 'error' listener throws on the same injected error. This is the
  // defect the test above guards against.
  it("NEGATIVE: a bare chokidar watcher without an error listener throws on the injected error", async () => {
    const bare = chokidar.watch(root, { depth: 1, usePolling: true, interval: 2000 });
    try {
      expect(() => bare.emit("error", new Error("ENOMEM: not enough memory, scandir"))).toThrow(/ENOMEM/);
    } finally {
      await bare.close();
    }
  });
});
