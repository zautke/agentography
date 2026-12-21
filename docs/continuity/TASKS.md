# TASKS — agentography

Checkbox state. Supersede with dated notes; do not delete history.

## Open (2026-12-08)
- [ ] INC-2026-12-008 follow-ups (incident is RES-4, mitigated; close at RES-5 when done):
  - [x] 2026-12-11 Bound unscoped `GET /api/stream` replay and large-session hydration: done in
        0.8.0 (tail-first window, yielding loads, SSE back pressure). Measured tolerances are in
        kb `projects/agentography/tracedeck-tolerances-and-back-pressure-2026-12-11`.
  - [ ] Watcher CPU ~45–67% at rest. chokidar polls every entry at depth 1: 22,784 on adagio
        (2,718 tracecap, 20,066 legacy), including `._*` AppleDouble and `events.spill.*` files.
        Its stats keep libuv's 4-thread pool saturated over the bind mount, so any async fs call
        queues behind them (measured 2026-12-11: an async tail read of a 125 MB session delivered
        nothing in 15 s; readTailLines reads synchronously for this reason). Ignore non-sink
        files and/or poll only `events.jsonl`/`manifest.json`.
  - [x] 2026-12-11 Chrome live check on largo (user-impersonation, screenshots, console clean):
        list, the 3.55 GB session (renders in ~2 s), payload, RAW, F5, a live session streaming.
  - [ ] The web client aborts its `/api/sessions` probe after 1200 ms. With 2,958 sessions
        (681 KB) the first load right after a container start shows "disconnected" and an empty
        list until the next poll (seen twice on the bench, 2026-12-11).
  - [ ] Some legacy trace files are unreadable by the container user (EACCES, logged/skipped).
  - [ ] Idle sessions' first new batch is hydrated silently, not pushed live (pre-existing).
- [ ] `markDeleted` keeps a removed session listed as `ended`, and opening it reads a missing
      directory. After `trace-curate.py --apply`, 2989 archived sessions stayed listed until
      `tracedeck-app` restarted. Drop removed sessions from the list instead.
- [ ] Run `trace-curate.py` on a schedule (policy: keep the 50 richest + hot, rest to cold).
- [ ] Re-verify largo `trace-prune-local` exits 0 now that the app serves (it refused while the
      app was starved: "could not list remote sink /traces/current").
- [ ] largo agy login (user, once, GUI terminal OAuth); then a live `agy -p` on largo must show
      `service.name=agy` spans with `host.name=largo.local`.
- [ ] Migrate `docs/blackboard/tracedeck/` (legacy names) into this continuity set by role.
- [ ] ADR: unified event schema (Phase 2 in PLANS).
- [ ] Decide fate of zautke/trace-capture (absorb or archive).
- [ ] Promote `development` → `main` (MAJOR bump) once Phase 1 is verified end to end.

## Done
- [x] 2026-12-11 0.8.0: measured TraceDeck tolerances on the real sink and added back pressure.
      Opening a session no longer scales with its file size: first event ~1–2 s from 1 MB to
      3.55 GB (was 140 s at 3.55 GB). `/healthz` stays responsive: no probe over 1 s (was 762).
      Unscoped stream 227 s → 6.1 s, with no probe failures (was 393). A stalled client is
      dropped at 8 MiB lag (its memory was unbounded).
- [x] 2026-12-08 0.7.0: `tracecap/scripts/trace-curate.py`. Kept the 50 most signal-rich
      sessions + 11 hot (12.33 GB) in `~/.claude-traces`; moved 2990 (5.17 GB) to
      `F:\cold-storage\claude-traces` with a restore manifest. App boot 5 s, 82 sessions.
- [x] 2026-12-08 `adagio.local` from largo: IPv6 was unbound on adagio's Wi-Fi, so AAAA got no
      answer and macOS waited its 5 s mDNS timeout on every lookup. Bound IPv6 on Wi-Fi:
      lookup 5.01 s → 0.007 s.
- [x] 2026-12-06 Extracted tracedeck + tracecap from dot-agents with full history.
- [x] 2026-12-07 Renamed agendography → agentography (repo, paths, env var, certs, kb).
- [x] 2026-12-07 0.2.0: TLS OTLP gateway, OpenCode prompt strip, opt-in Langfuse, lockfile.
- [x] 2026-12-07 0.3.0: tracecap runbook/docs/sync scripts moved in; largo LaunchAgents repointed.
- [x] 2026-12-07 `.gitattributes` (LF in repo, native checkout, shell LF).
- [x] 2026-12-08 0.4.0: agy OTel hook adapter (live on adagio; header decoding fixed).
- [x] 2026-12-08 0.5.0: boot-scan outage fix (INC-2026-12-008 restored 03:19:21Z).
- [x] 2026-12-08 0.6.0: continuity set adopted (this file).

## Open (2026-12-21) — supersedes nothing above; adds the overhaul
- [x] 2026-12-21 Owner decisions D1–D5 answered (all recommendations approved; D1 adds M1).
- [x] M1: one canonical OTel GenAI semantic map in `packages/schema` (A: mirrored/equated with
      semconv version + stability; B: custom with reason); golden-fixture test fails on any
      unmapped emitted attribute; then deprecate every other mapping doc (kb + fintech-marketplace PR).
- [x] Execute plan workstreams S1–S7, W1–W7, C1–C5 (kb plan note), per D2's branching answer.
  - [x] W1 first: `useVirtualizer` in `tracedeck/web/src/components/shared/Lane.tsx:56` has no `getItemKey`, and
        the 6000-event front trim at `tracedeck/web/src/stores/sessionStore.ts:179` (`MAX_EVENTS = 6000`, line 13) shifts indices. This is the root cause of
        the open timeline row-overlap defect (TanStack issues #1133, #1423).
  - [x] S7 first: handle chokidar `FSWatcher` and tailer `error` events (log, back off, retry), plus
        a negative test that injects a watcher error and asserts the process survives.
- [x] Version drift: `tracedeck/**/package.json` were `0.8.0` while CHANGELOG released `0.8.1`; fixed in the 0.8.2 release commit.
- [ ] kb consolidation: verify the three manifests, integrate into the hub, and act on the
      "Outside kb" lists (repo-side deprecation needs its own decision per repo).
- [ ] Decide fate of zautke/trace-capture (ties to D3).
- [ ] Flaky on the Windows host only (pre-existing, PR #8): `tailer.test.ts` "re-reads a file
      replaced between the window and the handoff" fails 1 of 4 parallel full runs, 0 of 12
      isolated. Cause unverified (rename/inode under load, possibly Defender).
- [x] At release: fold the per-sub-branch "### Added" bullets the build-stamp hook created into
      the one task bullet (Keep a Changelog, one bullet per task).
- [ ] (production `.env` done 2026-12-21) After release: repoint the largo LaunchAgents (dot-agents) from the `.sh` shims to the
      `.py` scripts, then delete the shims; production `.env`: `GRAFANA_PORT=14552`,
      `TRACEDECK_IDLE_AFTER_MS=300000`, `TRACEDECK_TEMPO_URL=http://otel-lgtm:3200`.
