# CURRENT_TASK_STATE — agentography

Rewritten in place. A tabula-rasa agent starts here.

## As of 2026-12-21T06:30Z

### Mandate (owner, 2026-12-21)
agentography is the **single source of truth** for capture (tracecap), viewing (TraceDeck) and
all agent OTel work. Everything elsewhere on that topic is moved in or deprecated and blocked
off. In the kb this is done under `projects/agentography/`: notes are moved in, and deprecated
notes carry a `⛔ DEPRECATED 2026-12-21 — SSoT is …` banner.

### Repo and production
- `development` = **0.8.1** (PR #7 `feat/otel-content-capture-on`, merge `f3a8751`): content
  capture is ON end to end (owner decision 2026-12-11).
  - **Version drift:** the three `tracedeck/**/package.json` still say `0.8.0`. The next release
    must bring them to the released version.
  - `main` is not promoted.
- Open PR: #9 (this continuity refresh).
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
- **Blocked on owner decisions D1–D5.** Do not start execution until they are answered.
  - D1, hierarchy labels: Project ▸ Session ▸ Turn ▸ Step, where an OTel trace = one prompt
    turn and the conversation = `session.id`. Recommended: keep these labels and show
    "Conversation" as the Session's display name.
  - D2: parallel sub-branches (server / web / consolidation) instead of the org's serial
    default. Recommended: parallel, to meet R5.
  - D3, every capture shows twice (legacy trace-capture + tracecap). Options: merge in the
    display only (S5) or retire the legacy hook (needs ADR-capture-port parity). Recommended:
    display-merge now, retire the hook after the parity check.
  - D4: delete the dead stream plane (0 `eventstream.jsonl` vs 436 `events.jsonl`).
    Recommended: delete.
  - D5: rename `tracecap/` → `capture/`. It touches live hooks on both hosts. Recommended:
    defer past the window.

### kb consolidation (started 2026-12-21 ~06:00Z)
- Three kb-curator agents searched all of master-kb (and the other kb projects) for
  agentography / tracecap / tracedeck / OTel notes, and moved, deprecated or linked them.
- Manifests: `projects/agentography/kb-consolidation-2026-12-21/manifest-a|b|c`. Each has a
  "Latest and final OTel work" section and an "Outside kb" section.
- Integration into the kb hub `projects/agentography/agentography-project-hub` is the lead's
  last step. Check the hub's Evolution log for whether it landed.

## Next action
1. Get D1–D5 from the owner (one ask, all five).
2. Read the three consolidation manifests. Finish the hub integration if it is missing.
   Repo-side "blocked off" items listed under "Outside kb" (e.g. zautke/trace-capture) need
   their own decision.
3. Execute the plan per D2, starting with W1 (virtualizer overlap fix) and S7 (watcher error
   handling): both are small, verified-root-cause fixes.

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
