# SESSION_LOG — agentography

Running log of every session from every coding CLI. Newest first. Append-only.

## 2026-12-21 — Claude Code (Opus 5.5), adagio, repo-agent session (owner of agentography)
- ~09:25Z: took ownership from the lead session (handoff kb
  `projects/agentography/agentography-handoff-prompt-for-the-repo-agent`).
- Recorded the owner's D1–D5 answers (2026-12-21) and the new workstream M1 in the continuity
  set. Cut `feat/tracedeck-consolidation-ui-overhaul` off `development` 28c3347; installed the
  build-stamp pre-commit hook in the main clone.

## 2026-12-09 → 2026-12-21 — Claude Code (Opus 5.5), adagio session bf4a05a5 (lead) + agents
- 2026-12-11: 0.8.0 (PR #8). Tolerances measured; bounded async cold loads; SSE back pressure;
  per-file `Last-Event-ID` cursors. Deployed 2026-12-16 (3107/3107 sessions indexed).
- 2026-12-20: 0.8.1 (PR #7, merge `f3a8751`). Content capture ON (OpenCode prompts no longer
  stripped; agy hook exports prompts, tool args, results); companion dot-agents#79.
- 2026-12-20: owner asked for the tracecap + tracedeck consolidation and a usable TraceDeck UI
  (R1–R5, due 2026-12-22).
  - 11 agents wrote inventory and research notes in kb `projects/agentography/ui-overhaul-2026-12/`.
  - The lead drafted the plan. It was parked at 11:00Z for INC-2026-12-013 (adagio RAM
    exhaustion from MCP/peer process fan-out).
  - INC-2026-12-013 landed in dot-agents:
    - 0.15.4: Job Object launch shim `mcp_launch.py` and the ProcReaper backstop;
    - 0.15.7: CLI generators point at shared HTTP singletons;
    - 0.15.8: peers as HTTP singletons.
    ProcReaper switched to `--apply` on 2026-12-21.
  - 0.15.6 turned telemetry content capture ON for Claude Code, Codex and Copilot CLI. It is the
    companion of agentography 0.8.1.
  - tracedeck-app crashed 10× that day on unhandled watcher `ENOMEM` errors (plan item S7).
- 2026-12-21: the owner made agentography the SSoT. Three Sonnet kb-curators consolidated every
  agentography/tracecap/tracedeck/OTel kb note into `projects/agentography/`, with manifests in
  `kb-consolidation-2026-12-21/`. A fourth recorded the session's runs in the run ledgers.
  Continuity was refreshed (PR #9) and a handoff was written for a fresh session in this repo.
  D1–D5 remain open with the owner.

## 2026-12-06 → 2026-12-08 — Claude Code (Opus 5.5), adagio session bf4a05a5 (lead) + agents A–H
- 2026-12-06: tracedeck + tracecap extracted from zautke/dot-agents with full history
  (`git filter-repo`; initial commit 02a7fd3). Agents in worktrees:
  - A: OTel gateway TLS receiver, OpenCode prompt strip, opt-in Langfuse, lockfile.
  - B: dot-agents hook rewiring; tracecap runbook/docs/scripts moved in.
  - C: trace-capture history reconcile.
  - D: CLI OTel settings.
  - E: braisenly-plugins 2.0.0, which removed duplicate trace hooks.
  - F: OpenCode v2 config.
- 2026-12-07:
  - Gemini CLI is retired; agy replaces it. agy has no native OTLP. Agent G built the hook
    adapter `tracecap/agy/agy_otel_hook.py` (PR #3) and the dot-agents agy hooks (dot-agents
    #67). It is live on adagio; a largo live run is blocked because agy is not logged in.
  - Renamed agendography → agentography everywhere: repo, clones, `AGENTOGRAPHY_HOME`,
    `~/.agentography/certs` (CA regenerated with the new CN), kb. dot-agents #66 was replaced
    by #70.
  - `.gitattributes` added: LF in the repo, native checkouts; adagio `core.autocrlf=true`.
- 2026-12-08:
  - Merged #1 (0.2.0) and #2 (0.3.0). The tracedeck stack was cut over to the main clone.
    The gateway and Grafana are healthy.
  - The app boot scan crash-looped (ENOMEM; 17.45 GB sink; adagio 0.4 GB RAM free).
    Incident INC-2026-12-008 opened. Agent H is fixing it on `fix/tracedeck-boot-scan`.
  - largo LaunchAgents repointed to `tracecap/scripts`. Prune refuses to run while the app
    is starved.
  - Codex P2 on #3 (OTLP header decoding) fixed in `a258eba`.
- kb: hub `projects/agentography/agentography-project-hub`, run ledger, release log,
  handoff prompt.
- 2026-12-08 (later): Codex P2 on #4 (SSE backlog for clients connected during boot) fixed by H.
  Merged #3 (0.4.0) and #4 (0.5.0). Production cut over at 03:19:20Z: boot scan of 3066 sessions in
  47.7 s, healthy, 0 restarts. INC-2026-12-008 is RES-4 (mitigated). The Chrome live check is
  blocked by `.local` resolution on largo. dot-agents 0.1.0–0.4.0 and trace-capture
  0.2.0–0.3.0 released the same session.
