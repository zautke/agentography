# Changelog

## [Unreleased]

## [0.8.4] - 2026-12-24

### Fixed

- The old viewer (`tracedeck/`) no longer hangs when more than 12 unloaded sessions are read at once: a session in use cannot be evicted, and sessions touched by a bulk sync load one at a time (INC-2026-12-018) (`fix/tracedeck-watcher-flood`)
  - 172 · [0ae95e9](https://github.com/zautke/agentography/commit/0ae95e928ebe096e27731e40139834507ce57dc2) fix(server): stop cold sessions evicting each other in an endless reload
  - 173 · [dc60042](https://github.com/zautke/agentography/commit/dc600423c43a46bdb87b6fbc7cdcfc0ebb1499cd) chore(tracedeck): package versions to 0.8.4

## [0.8.3] - 2026-12-21

### Changed

- tracecap + TraceDeck consolidation and UI overhaul (R1–R5, owner answers D1–D5 of 2026-12-21): Project ▸ Session ▸ Turn ▸ Step navigation, a full-conversation facsimile, watcher error handling, one pnpm workspace with a shared schema, the dead stream plane deleted, and one canonical OTel GenAI semantic map in `packages/schema` (M1) (`feat/tracedeck-consolidation-ui-overhaul`)
  - 114 · [620acce](https://github.com/zautke/agentography/commit/620acce40d60edd478d75e9c4635733392c2367d) docs(changelog): task bullet for feat/tracedeck-consolidation-ui-overhaul
  - 115 · [1cb01af](https://github.com/zautke/agentography/commit/1cb01af30058fdcbec31b8a8faba24cdf4ffbe84) docs(continuity): record owner answers D1-D5 and workstream M1
  - 116 · [ca07510](https://github.com/zautke/agentography/commit/ca0751029127f372e2147eba65460a434e13ee1b) fix(server): handle watcher and tailer errors with backoff retry (S7)
  - 116 · [2be0fc2](https://github.com/zautke/agentography/commit/2be0fc2a3d688b4ac5ac24c58acf1b345877d4ed) feat(schema): canonical OTel GenAI semantic map
  - 117 · [4fe4b40](https://github.com/zautke/agentography/commit/4fe4b40b032d08680202adae42b30fa680e7bf50) fix(schema): strict Prometheus suffixes and collector tool: span names
  - 117 · [030ecb4](https://github.com/zautke/agentography/commit/030ecb41ec32ef60d3c403d810f9044d9c2c12ad) fix(web): stable virtualizer keys so trimmed lanes stop overlapping (W1)
  - 118 · [16bc657](https://github.com/zautke/agentography/commit/16bc6577ce8cbf11e3a4444d7caab8c2b202840a) feat(web): tree navigation, URL state and transcript lens (W2-W7)
  - 118 · [1e5a670](https://github.com/zautke/agentography/commit/1e5a670f72f6c52003f4d9a74fa8415bbb55a7e5) refactor(server): delete the dead eventstream.jsonl stream plane (C2)
  - 118 · [7954d29](https://github.com/zautke/agentography/commit/7954d292ba311bd0fba7919435b2c3d3e7bc3114) refactor(tracecap): delete Plane 2 event-stream plane, ast-indexer dashboard and grafana compose
  - 119 · [ebeb62b](https://github.com/zautke/agentography/commit/ebeb62ba5fcbed64be32489ce6a69621685f2ea8) feat(tracecap): port trace-sync-adagio and trace-prune-local to Python
  - 119 · [f19daf7](https://github.com/zautke/agentography/commit/f19daf722df48418da9b8de576981e1acb75f178) fix(web): time out hung API requests so the transcript shows an error
  - 119 · [ccb41dc](https://github.com/zautke/agentography/commit/ccb41dc9bd876e2574cc15ee5f644b41607eea23) feat(server): one row per session, richer SessionInfo, projects, turns and facsimile (S1-S5)
  - 120 · [45109c2](https://github.com/zautke/agentography/commit/45109c214fee821b4173e31e67c776d53fcb26dc) build(workspace): one pnpm workspace and lockfile at the repo root
  - 120 · [0ba1ab6](https://github.com/zautke/agentography/commit/0ba1ab672c86311f173eeca5698ccbf7947e21a8) feat(server): join Tempo trace ids onto turns when TRACEDECK_TEMPO_URL is set (S6)
  - 120 · [304b2a8](https://github.com/zautke/agentography/commit/304b2a8b3da86c6f075cdb595d9b491c0f6198dd) feat(web): keyboard step, turn, edge and fold in every lens (W7)
  - 121 · [d3fd232](https://github.com/zautke/agentography/commit/d3fd23222cfbb4e96342aa0fdf638df7c6bc5947) fix(grafana): move GRAFANA_PORT from 4350 to 14552
  - 121 · [4776d9c](https://github.com/zautke/agentography/commit/4776d9ccd1f5f84d0420deffc3cc318cff24aa17) fix(server): never title a session from a harness-injected <...> prompt (S4)
  - 128 · [b3c3c1c](https://github.com/zautke/agentography/commit/b3c3c1c47883783d7af6fdbdc33fd737f9202406) Merge pull request #11 from zautke/feat/tracedeck-consolidation-ui-overhaul--m1
  - 128 · [8631e70](https://github.com/zautke/agentography/commit/8631e70236cac6d2087ea98e0cc921d7f5f29c5e) Merge branch 'feat/tracedeck-consolidation-ui-overhaul' into feat/tracedeck-consolidation-ui-overhaul--web
  - 129 · [3273408](https://github.com/zautke/agentography/commit/3273408737bec15abce930e61c935ce5d1cc512e) Merge branch 'feat/tracedeck-consolidation-ui-overhaul' into feat/tracedeck-consolidation-ui-overhaul--server
  - 129 · [48954ca](https://github.com/zautke/agentography/commit/48954cab092dc27226a5bfe02140f57f9f29165f) fix(web): vite config requires its .env keys and proxies by name
  - 130 · [7f9f74b](https://github.com/zautke/agentography/commit/7f9f74b351bf7e5a572740de74d9471272571735) chore(config): TRACEDECK_IDLE_AFTER_MS and TRACEDECK_TEMPO_URL in .env.example and compose
  - 130 · [e577594](https://github.com/zautke/agentography/commit/e577594f78d56e4fbbb409bef1446e3c54db4c04) fix(web): meet the server's facsimile contract and index read time
  - 131 · [ad688f0](https://github.com/zautke/agentography/commit/ad688f067f6e2dba41b723f32c9230b3b86c01af) fix(web): retryable facsimile load and session-level nested step selection
  - 131 · [2692d64](https://github.com/zautke/agentography/commit/2692d644e02308e9c98de340fd4e033540239913) fix(server): rebuild the transcript index when its sources change; root-only turn stats (Codex P2)
  - 132 · [4402f94](https://github.com/zautke/agentography/commit/4402f94920206c8823df5d342acdb3fa1c62bd60) fix(web): restart transcript paging on a stale facsimile cursor (409)
  - 132 · [4746397](https://github.com/zautke/agentography/commit/4746397422d83af77647ce1d3ce3966b9599617c) fix(server): bind facsimile cursors to their sources; merge a resumed session's tail after its raw snapshot (Codex P2)
  - 133 · [6e555c4](https://github.com/zautke/agentography/commit/6e555c4ee89db4a8d6397bf1cea7fb8510b15119) fix(web): refresh turns of a growing conversation; malformed MultiEdit shows raw (Codex P2)
  - 133 · [cd0aee8](https://github.com/zautke/agentography/commit/cd0aee8523962a8d01066ece0840399bb330dca4) test(server): give the watcher tests a timeout above their own poll budget
  - 134 · [835f4e5](https://github.com/zautke/agentography/commit/835f4e534f397ebd05258f9818255f5caf812c3e) fix(server): facsimile pages never wait for the transcript index (R3)
  - 134 · [a642e7c](https://github.com/zautke/agentography/commit/a642e7cdf71d370cc96d9f04350f276ac68b02a2) fix(web): choosing the same turn again scrolls to it (Codex P2)
  - 135 · [c5f8a56](https://github.com/zautke/agentography/commit/c5f8a566f6f608756e4a492599b356c81b37091b) fix(server): subagent dedupe, idle announcements, turn state on replay (Codex P2)
  - 135 · [b18b9bf](https://github.com/zautke/agentography/commit/b18b9bf55435644b68508729f94d7eb6114e6977) fix(web): turn-aware J/K without a step; unknown content shows raw (Codex P2)
  - 136 · [d16d459](https://github.com/zautke/agentography/commit/d16d4594deee3db1723a7b3393cb83894a4fed3c) fix(server): carry a subagent's turn across its records and pages (Codex P2)
  - 155 · [b70a811](https://github.com/zautke/agentography/commit/b70a81177e32c95dcc0b82f8625e987777b09705) Merge branch 'feat/tracedeck-consolidation-ui-overhaul' into feat/tracedeck-consolidation-ui-overhaul--web
  - 156 · [22aca4e](https://github.com/zautke/agentography/commit/22aca4e5b3d6f668e0da63008b42863d5476a12d) fix(web): catch the transcript up when its stream reopens (Codex P2)
  - 158 · [006de1a](https://github.com/zautke/agentography/commit/006de1ad838d42de4c466e46ff72334470711d9b) Merge pull request #14 from zautke/feat/tracedeck-consolidation-ui-overhaul--web
  - 159 · [c6349f9](https://github.com/zautke/agentography/commit/c6349f9d37e42ddfac1d953ccb5c7ba8be1363cc) fix(web): accept unindexed sessions; no false disconnected on cold load
  - 160 · [7a8b755](https://github.com/zautke/agentography/commit/7a8b755f2b26b8e4c6f9a3725f0e202bac8c35a7) fix(tracedeck): idle for eventless sessions, server agent counts, keys after a tree click
  - 161 · [1d4bbe8](https://github.com/zautke/agentography/commit/1d4bbe86532e913cf890e12718836e4d24261a1e) fix(web): turns still paging in are not counted as new
  - 162 · [d8327fc](https://github.com/zautke/agentography/commit/d8327fcdb32ecab9ed0239806ce8aeded3ef2b66) docs(changelog): one task bullet for the overhaul
  - 118 · [6169866](https://github.com/zautke/agentography/commit/6169866ba478ce300d37866ddbc96cf3650dcc14) docs(continuity): record S7, W1, M1 and the launched sub-branch agents
  - 122 · [d55ae9e](https://github.com/zautke/agentography/commit/d55ae9e760d71575fbf4e12ad31781d6972a5d94) docs: one root README and docs organized by role
  - 118 · [035aafe](https://github.com/zautke/agentography/commit/035aafe7808ecca8d20715226d7acab479a808d4) fix(schema): .total metric stems accept only [unit]_total
  - 129 · [efc2e92](https://github.com/zautke/agentography/commit/efc2e9273270f16071815464040ed8436d758c13) docs(continuity): record the integration-check findings in TASKS
  - 157 · [84564b1](https://github.com/zautke/agentography/commit/84564b16a789dc7b73928fe504472af362c0ee93) fix(web): reselecting a cleared step scrolls to it (Codex P2)
  - 163 · [0f53c7e](https://github.com/zautke/agentography/commit/0f53c7edc60e66e6901e8d9099b52b8d7f9d1b3a) docs(continuity): overhaul deployed; workspace packages to 0.8.3
  - 165 · [149a554](https://github.com/zautke/agentography/commit/149a55411a11b4326c037f7087dac0658c3f91a6) fix(server): serve the web UI from memory; per-agent turns; cursors notice rewritten files
  - 166 · [ed64b59](https://github.com/zautke/agentography/commit/ed64b59ce8b9df8ccb9dc44476d014c72edc2fdb) fix(server): restart a transcript index whose scan failed midway (Codex P2)
  - 167 · [c3e6625](https://github.com/zautke/agentography/commit/c3e6625c327b90af1ede983bd85a10cb0ae8b930) fix(tracedeck): malformed content entries cannot block a conversation (Codex P2)
  - 168 · [6c23f79](https://github.com/zautke/agentography/commit/6c23f79e6dba1d32821c1f5a868c60dc906e6af2) fix(tracedeck): whole-snapshot dedupe; catch up when the stream reopens mid-load (Codex P2)
  - 169 · [0e54127](https://github.com/zautke/agentography/commit/0e5412783f4109f87a8da47324cf586a679e6fc5) docs(continuity): 0.8.3 state and lessons

## [0.8.2] - 2026-12-20

### Changed

- Continuity set refreshed for the 2026-12-21 hand-off: agentography is the single source of truth for capture, TraceDeck and agent OTel work (kb consolidated into `projects/agentography/`); TraceDeck UI overhaul plan parked on owner decisions D1–D5 (`docs/continuity-2026-12-21-consolidation-handoff`)
  - 110 · [26327e2](https://github.com/zautke/agentography/commit/26327e248e24e78e5c9d48982d86438fc85b6309) docs(changelog): task bullet for docs/continuity-2026-12-21-consolidation-handoff
  - 111 · [2f4ea8d](https://github.com/zautke/agentography/commit/2f4ea8deb758a3f5d5b829120808b3aba65f2f9e) docs(continuity): refresh the six-file set for the 2026-12-21 hand-off

## [0.8.1] - 2026-12-20

### Changed

- Content capture ON end to end: the collector no longer strips OpenCode prompts and the agy hook exports prompts, tool arguments and results (owner decision 2026-12-11; companion of zautke/dot-agents#79) (`feat/otel-content-capture-on`)
  - 106 · [dbfabf3](https://github.com/zautke/agentography/commit/dbfabf378601d17f41fab375cf8b0e146a561480) Merge remote-tracking branch 'origin/development' into feat/otel-content-capture-on
  - 94 · [8a38605](https://github.com/zautke/agentography/commit/8a38605ee0f21af930ac25933f8a5db513e74d51) feat(otel): export content; stop stripping it
  - 95 · [98a986f](https://github.com/zautke/agentography/commit/98a986f8d93783c8ac08d02eb7300d4681e71de9) docs(otel): describe content capture, drop the prompt-stripping section
  - 96 · [0f59270](https://github.com/zautke/agentography/commit/0f59270012e9bdae2e3959cf6aba3f7f31b6f703) docs(runbook): formal cutover procedure for OTel content capture
  - 107 · [022b8ac](https://github.com/zautke/agentography/commit/022b8ac4179d6a9151b0d076518826499088a0ae) docs(changelog): task bullet for feat/otel-content-capture-on

## [0.8.0] - 2026-12-11

### Fixed
- **Opening a large session froze TraceDeck.** A cold open drained the session's whole `events.jsonl` synchronously, at ~40 ms per MB. Every client, the SSE heartbeats and `/healthz` stopped meanwhile: 140 s for a 3.55 GB session. An unscoped `/api/stream` was frozen for 227 s, and 393 of 1,176 `/healthz` probes failed.
  - `readTailLines` now reads only the last `MAX_EVENTS` lines, backward, one 1 MB chunk per event-loop turn. The tailer resumes at the window's end, and the ring ends up holding exactly what a full drain would. The tailer starts with the window's inode, so a file replaced during the load is re-read from its start.
  - Hydrate is async: one load per session, shared by every reader, yielding per 1 MB parsed.
  - Live arrivals and legacy files take the same path.
  - Replay suppression is per session, so one session's load cannot swallow another's live events.
  - Measured on the real corpus (9 sessions, 1 MB to 3.55 GB): backlog delivered in 0.05–1.7 s at every size, and no `/healthz` probe over 1 s (was up to 762 per open). Unscoped stream: 6.1 s, `/healthz` p50 5 ms, no failures.
- **Live SSE writes were fire-and-forget, so a client that stopped reading grew the heap without bound** (+150 MiB over the no-client control in 120 s at 50 lines/s).
  - Every frame now goes through one serialized, awaited write chain.
  - A client more than `MAX_CLIENT_LAG_BYTES` (8 MiB) behind is dropped and its socket destroyed. This counts queued frames plus live events held while its backlog replays. Measured: dropped at 8.4 MB, with memory equal to the control.
  - Reconnects resume from `Last-Event-ID`. Each SSE `id:` now carries the session's cursor in both files, `sink:sessionId[:seq][:stream:lineNo]` (sse-protocol.md §2), and each file resumes on its own. A single frame id skipped events appended during a disconnect once a reload had rebuilt the history.
  - A reload of a session no longer swallows appends that land while it reads; it suppresses only what was already announced.
  - Replay yields per 1 MB written. A fast reader used to keep every write on a microtask and hold the loop for the whole window: 2.1 s for 57 MB.
- **An unreadable file during a live poll (EACCES while the host writer holds it) is logged, not fatal.** The poll had moved into a promise continuation, outside the watcher's try/catch, and crashed the bench on the real sink.

### Added
- `tracedeck/scripts/tolerance.mjs`: one load against a running server. It probes `/healthz` every 100 ms and samples `docker stats`, in `stream`, `stall` or `idle` mode, and prints one JSON line. A `stream` run ends only after every in-scope session's newest event has arrived (`headsMissing: 0`).
- `tracedeck/scripts/live-append.mjs`: replays real tracecap lines into a live session at a fixed rate.

## [0.7.0] - 2026-12-08

### Added
- `tracecap/scripts/trace-curate.py` (uv script): ranks a sink's sessions by signal (distinct tools, tool calls, prompts, subagents, distinct events, assistant turns, active minutes, both capture planes; log-scaled), keeps the top `--keep` (default 50) plus sessions written within `--hot-hours`, moves the rest to `--archive` and writes a `_manifest-<ts>.json` there. Dry run unless `--apply`. Safe on a live sink: freshness rechecked before each move, files vanishing mid-scan tolerated, fields read from the whole event envelope, overlapping sink/archive refused (exit 2), archive collisions skipped and reported, and every run writes its own manifest (exclusive create) recording each outcome (`moved`, `kept-hot`, `skipped-collision`, `failed`). `test_trace_curate.py`: 6 tests.

## [0.6.0] - 2026-12-08

### Added
- `docs/continuity/`: the canonical six-file continuity set (PLANS, TASKS, CURRENT_TASK_STATE, SESSION_LOG, REMEMBER, INSTRUCTIONAL_INSIGHTS) carrying project state, invariants, open work and lessons for any agent picking up the repo.

## [0.5.0] - 2026-12-08

### Fixed
- tracedeck-app serves within ~1 s of start whatever the sink volume (INC-2026-12-008): the HTTP server listens before the boot scan; the scan runs async, newest sessions first, one session per event-loop turn, and indexes list metadata from bounded head/tail windows instead of draining every file; `/healthz` reports `ready`/`indexed`/`total`. Tailer reads 1 MB per call and drops lines over 32 MB instead of buffering them. An unreadable sink file (EACCES) in a watcher handler is logged instead of crashing the process.
- An SSE client that connects while the boot scan is still running receives a session's backlog when the scan indexes it (registry `session-indexed` event), instead of a blank session until reload.

### Added
- Compose healthcheck for `tracedeck-app` on `/healthz`.

## [0.4.0] - 2026-12-07

### Added
- `tracecap/agy/agy_otel_hook.py`: a uv PEP 723 hook that turns Antigravity CLI (agy) PostToolUse, PostInvocation and Stop events into OTLP spans (`service.name=agy`) with token usage from the conversation transcript. It always exits 0 and exports from a detached process. It reads `AGENT_OTEL_*` (optionally through `--machine-env`) or the standard `OTEL_EXPORTER_OTLP_ENDPOINT`/`_HEADERS`.
- `tracecap/agy/test_agy_otel_hook.py`: payload-to-span mapping and header-parsing checks.

### Fixed
- OTLP headers go through the SDK's `parse_env_headers(liberal=True)`, so a percent-encoded `Authorization=Bearer%20…` is decoded instead of sent literally (which got 401).

## [0.3.0] - 2026-12-07

### Added
- `tracecap/RUNBOOK.md`, `tracecap/docs/trace-capture.md` and `tracecap/scripts/` (`trace-sync-adagio.sh`, `trace-prune-local.sh`, `test_trace_sync_adagio.py`) moved here from dot-agents; hooks resolve them through `AGENTOGRAPHY_HOME`.
- `tracecap/tracecap/tests/test_hook_protocol.py`: the `trace_entry.py` half of the hook-protocol test.

### Changed
- The braisenly tracecap divergence is recorded; agentography keeps its eventstream sink default (`~/.tracecap-traces`).

## [0.2.0] - 2026-12-07

### Added
- TLS OTLP/HTTP receiver `otlp/tls` with bearer auth on `OTLP_HTTPS_PORT` (14319); private CA and server cert from `tracedeck/scripts/new-otel-certs.ps1` into `OTEL_CERT_DIR`.
- `transform/strip_opencode_prompts` drops `ai.prompt*` from `service.name=opencode*` spans.

### Changed
- `.gitattributes`: the repo stores LF and checkouts use native line endings; shell scripts stay LF.
- Langfuse fan-out is opt-in (`collector.langfuse.yaml` + `compose.langfuse.yml`); endpoint from `LANGFUSE_OTLP_ENDPOINT`.
- Project renamed agendography → agentography; cert dir `~/.agentography/certs`.

### Fixed
- `pnpm-lock.yaml` restored so the app image builds with `--frozen-lockfile`.

### Removed
- `TRACE_OTEL` from tracecap config.

[Unreleased]: https://github.com/zautke/agentography/compare/v0.8.4...HEAD
[0.8.4]: https://github.com/zautke/agentography/compare/v0.8.3...v0.8.4
[0.8.3]: https://github.com/zautke/agentography/compare/v0.8.2...v0.8.3
[0.8.2]: https://github.com/zautke/agentography/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/zautke/agentography/releases/tag/v0.8.1
