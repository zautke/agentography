# CURRENT_TASK_STATE — agentography

Rewritten in place. A tabula-rasa agent starts here.

## As of 2026-12-21T22:30Z — 0.8.3 cut on the task branch, live in production, awaiting Codex on PR #10

- All four sub-branch PRs are merged into `feat/tracedeck-consolidation-ui-overhaul`: #12
  consolidation, #11 M1, #13 server, #14 web (each reviewed by Codex). R1–R4 are built.
- Production (adagio, `tracedeck/`) runs the task branch. App `http://adagio.local:14551`,
  Grafana moved to `http://adagio.local:14552`. The production `.env` has `GRAFANA_PORT=14552`,
  `TRACEDECK_IDLE_AFTER_MS`, `TRACEDECK_TEMPO_URL`. Rollback: image
  `tracedeck-app:rollback-0.8.2` + `~/.agentography/env-backups/tracedeck.env.20261221-pre-overhaul`.
- Live Chrome run done on adagio; defects found there were fixed (see the kb run ledger).
- Left: Codex review of #10, merge, tag, the four release surfaces, housecleaning, then the
  post-release items in TASKS (largo LaunchAgents, D3 parity check, fintech-marketplace PR #2).
- Everything below this section is the history of how it got here.
## As of 2026-12-21T10:00Z (repo agent took ownership from the lead session at ~09:25Z)

### Mandate (owner, 2026-12-21)
agentography is the **single source of truth** for capture (tracecap), viewing (TraceDeck) and
all agent OTel work. Everything elsewhere on that topic is moved in or deprecated and blocked
off. In the kb this is done under `projects/agentography/`: notes are moved in, and deprecated
notes carry a `⛔ DEPRECATED 2026-12-21 — SSoT is …` banner.

### Repo and production
- `development` = **0.8.2** (PR #9, this continuity refresh). The release commit also brought the
  three `tracedeck/**/package.json` from a stale `0.8.0` to `0.8.2`.
  - 0.8.1 (PR #7 `feat/otel-content-capture-on`, merge `f3a8751`) turned content capture ON end
    to end (owner decision 2026-12-11).
  - `main` is not promoted.
- No open PRs after #9.
- adagio production, compose project `tracedeck` from `C:\Users\me\dev\agentography\tracedeck`:
  - `tracedeck-app` healthy;
  - `tracedeck-otel-gateway` and `tracedeck-otel-lgtm` up;
  - `http://adagio.local:14551/healthz` returns 200.
- 2026-12-20: `tracedeck-app` crashed 10× on a transient `ENOMEM` from the chokidar watcher
  and tailer `error` events on the bind mount. Those events are unhandled. Fix = plan item S7.
  Cause: adagio RAM exhaustion, INC-2026-12-013.

### In flight: consolidation + TraceDeck UI overhaul (requirements R1–R5, due 2026-12-22)
- Plan (DRAFT, parked, nothing executed): kb
  `projects/agentography/ui-overhaul-2026-12/plan-draft-consolidation-and-ui-overhaul`,
  plus its 11 inventory and research notes in the same folder.
- R1: merge tracecap + tracedeck into one project; keep what is worthwhile, delete the rest.
- R2: menu-navigable list grouped Project → Session → Conversation (trace) → Steps.
- R3: opening a conversation shows a sequential facsimile of the entire conversation.
- R4: no useful functionality is removed.
- R5: done within 2 days.
- **Owner ANSWERED D1–D5 on 2026-12-21** (kb plan note, section "Owner answers (2026-12-21)").
  Do not ask again. The plan is unblocked and executing.
  - D1 APPROVED: Project ▸ Session ▸ Turn ▸ Step, "Conversation" as the Session display name.
    Added requirement **M1**: ONE canonical semantic map in `packages/schema`, holding
    (A) every org attribute/span/event/metric mirrored from or equated to the OTel GenAI
    semantic conventions (semconv version + stability) and (B) every custom attribute with a
    reason. Semconv names verified against the current spec (web + Context7, version and date
    cited). The golden-fixture test fails on any emitted attribute missing from the map. Then
    every other mapping doc is deprecated (kb banner; fintech-marketplace pointer via its own PR).
    Source inventory: kb `projects/agentography/research/otel-semantic-mapping-source-inventory-2026-12-21`.
  - D2 APPROVED: parallel sub-branches (server, web, consolidation, plus M1). Agents are Sonnet
    or Opus; Fable only with a stated, convincing argument.
  - D3 APPROVED: merge legacy and tracecap rows in the display now (S5); retire the legacy hook
    after the ADR-capture-port parity check.
  - D4 APPROVED: delete the stream plane (C2).
  - D5 APPROVED: defer renaming `tracecap/` past this window.
- Task branch `feat/tracedeck-consolidation-ui-overhaul` off `development` (28c3347), draft
  PR #10. Sub-branches `feat/tracedeck-consolidation-ui-overhaul--{server,web,consolidation,m1}`,
  worktrees under `.worktrees/`, each with its own PR into the task branch.
- Done on the task branch (2026-12-21, tests green, mutants killed; NOT yet deployed or
  live-verified): S7 `ca07510` (watcher `error` handler, backoff rescan, transient poll retry,
  legacy no-drop) and W1 `030ecb4` (getItemKey, anchorTo/followOnAppend, react-virtual 3.15.4).
- M1 PR #11 (`--m1`, head 2be0fc2): `packages/schema/semantic-map.json`, 163 entries (70 A /
  93 B), test 10/10. Open: fintech-marketplace pointer PR.
- Agents launched ~10:15Z: td-server (S1–S6 + C2 server, Opus), td-web (W2–W7, Opus),
  td-consolidation (C1–C5, Sonnet). Each opens a draft PR into the task branch.

### kb consolidation (started 2026-12-21 ~06:00Z)
- Three kb-curator agents searched all of master-kb (and the other kb projects) for
  agentography / tracecap / tracedeck / OTel notes, and moved, deprecated or linked them.
- Manifests: `projects/agentography/kb-consolidation-2026-12-21/manifest-a|b|c`. Each has a
  "Latest and final OTel work" section and an "Outside kb" section.
- Integration into the kb hub `projects/agentography/agentography-project-hub` is the lead's
  last step. Check the hub's Evolution log for whether it landed.

## Next action
1. (Done 2026-12-21: D1–D5 answered.)
2. Read the three consolidation manifests. Finish the hub integration if it is missing.
   Repo-side "blocked off" items listed under "Outside kb" (e.g. zautke/trace-capture) need
   their own decision.
3. (W1 and S7 done.) Integrate the sub-branch PRs into the task branch as each one lands
   (Codex review first; resolve lockfile conflicts by re-running pnpm install). Then deploy,
   run the live Chrome check (W1 overlap, facsimile, tree, menus), get Codex review on #10,
   and release with `build_stamp.py --prepare-merge`, the three package.json bumped, and the
   four release surfaces.

## Do not
- Probe `GET /api/stream` without `session=`/`since=` against production.
- Run `docker compose down -v`, delete trace data, or fall back to IP literals.
- Start scheduled trace curation (deferred by the owner).

## Pointers
- kb:
  - hub `projects/agentography/agentography-project-hub`;
  - handoff `projects/agentography/agentography-handoff-prompt-for-the-repo-agent`;
  - run ledger `projects/agentography/agentography-run-ledger-append-only`;
  - release log under `projects/agentography/releases/`.
- Incidents: INC-2026-12-008 (closed RES-5) and INC-2026-12-013 (host RAM, open), under
  kb `incident/`.
