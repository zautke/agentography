# PLANS — agentography

Living plan. Supersede with dated notes; never silently rewrite. Load order for a fresh agent:
CURRENT_TASK_STATE → REMEMBER → PLANS → TASKS → newest SESSION_LOG entry.

## Goal
One project that captures, stores and visualizes everything a coding-agent session does,
for every agent CLI the org runs (Claude Code, Codex, Copilot, OpenCode, agy), on both hosts
(adagio = Windows, Docker host; largo = macOS, disk-constrained). Merge the two imported
subprojects (tracecap, tracedeck) and improve them substantially. The legacy pipeline
(zautke/trace-capture) is to be absorbed or retired by an explicit decision.

## Current facts (2026-12-08)
- Repo https://github.com/zautke/agentography (public). `development` releases 0.2.0 (#1),
  0.3.0 (#2), 0.4.0 (#3 agy hook), 0.5.0 (#4 boot-scan fix), 0.6.0 (continuity). Renamed from
  agendography 2026-12-07.
- `tracecap/`: stdlib-only Python capture for Claude Code hooks (`trace_entry.py`), Plane 1
  `events.jsonl` + Plane 2 `eventstream.jsonl` into `TRACE_DIR` (default `~/traces`);
  `tracecap/scripts/` largo→adagio sync and prune (largo LaunchAgents point here);
  `tracecap/agy/agy_otel_hook.py` (after #3) turns agy hook events into OTLP spans.
- `tracedeck/`: compose project `tracedeck` on adagio, run from the main clone
  `C:\Users\me\dev\agentography\tracedeck` (untracked `.env` is SSoT):
  app UI and API on host port 14551 (container 14550), OTel gateway (otelcol-contrib 0.151.0; OTLP gRPC 14317,
  HTTP 14318, TLS 14319 with bearer + private CA `~/.agentography/certs`),
  `grafana/otel-lgtm` (Grafana :4350; Tempo/Loki/Prometheus).
- Wiring lives in zautke/dot-agents (not here): env contract `AGENTOGRAPHY_HOME`, Claude hooks,
  agy `hooks.json`, OTel shims for opencode/copilot, Codex `[otel]`.
- INC-2026-12-008 (SEV-4): the app boot scan of 17.45 GB `~/.claude-traces` crash-looped under
  adagio RAM exhaustion. Restored by 0.5.0 (RES-4); follow-ups in TASKS.

## Phases
1. Stabilize (now): boot-scan fix + healthcheck; trace retention policy; prune working again.
2. Unify capture: one event schema across tracecap planes, legacy trace-capture and OTLP
   (decide: OTLP-first with tracecap as a local sink, or the reverse). ADR required.
3. Unify view: tracedeck reads every source (files + Tempo/Loki) for all CLIs.
4. Retire duplication: absorb or archive zautke/trace-capture.

## Non-goals
- No local LLM models or large caches on largo.
- No prompt content exported off-host by default (OpenCode prompts stripped at the gateway;
  agy hook never exports prompts/tool args).

## 2026-12-21 — supersedes "Current facts (2026-12-08)", "Phases" and the prompt-content non-goal
- **SSoT mandate (owner, 2026-12-21).** agentography is the single source of truth for capture,
  viewing and agent OTel work. Other kb notes on the topic are moved into
  `projects/agentography/` or deprecated and blocked off (manifests in
  `projects/agentography/kb-consolidation-2026-12-21/`).
- **Releases since 2026-12-08:**
  - 0.7.0 `trace-curate.py` retention;
  - 0.8.0 tolerances and back pressure;
  - 0.8.1 content capture ON. The owner decided on 2026-12-11 that prompts, tool arguments
    and results are exported. This supersedes the "no prompt content exported" non-goal.
- **Phases 2–4 are now one plan:** kb
  `projects/agentography/ui-overhaul-2026-12/plan-draft-consolidation-and-ui-overhaul` (R1–R5,
  due 2026-12-22). It is DRAFT and awaits owner decisions D1–D5 (see CURRENT_TASK_STATE).
- Workstreams:
  - Server S1–S7: projects/turns/facsimile APIs, real status, legacy+tracecap dedupe, Tempo join,
    watcher error handling.
  - Web W1–W7: virtualizer fix, router, sidebar tree, breadcrumb menus + Ctrl+K, Transcript
    facsimile lens, Inspector, keyboard map.
  - Consolidation C1–C5: root pnpm workspace + shared schema, delete dead planes, port shell
    scripts to Python, one kb hub, Grafana port > 10000.
- 2026-12-21: D1–D5 answered by the owner (all approved; D1 adds workstream M1, the canonical
  OTel GenAI semantic map in `packages/schema`). Execution is parallel per D2.
- Hierarchy (D1 approved; Session displays as "Conversation"): Project → Session (`session.id`, facsimile unit) → Turn (promptId /
  OTel trace) → Step (transcript uuid). The facsimile is built from the native transcript,
  not from OTel; Claude captures carry no trace_id.
