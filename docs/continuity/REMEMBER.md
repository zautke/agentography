# REMEMBER — agentography

Durable facts, invariants and pitfalls. Append-only, dated. Corrections are appended, never
rewritten away.

## 2026-12-08
- adagio is Windows: PowerShell only (Bash/MSYS banned). largo is macOS: bash; never zsh.
- largo is disk-constrained: `df -h ~` before any write > 50 MB; no local models.
- Docker runs only on adagio. From largo: `docker --context adagio-ssh …`. Never
  `docker compose down -v`. adagio Docker services are never down (outage = SEV-4/5 incident).
- All servers bind 0.0.0.0; URLs use `adagio.local` from `.env`; no IP literals; ports > 10000.
- Config SSoT: `tracedeck/.env` (untracked; template `.env.example`). Code fails when a
  variable is unset; no hardcoded host defaults.
- Python: uv only (`uv add`, `uv add --script`, `uv run`, `uv tool install`). Node: pnpm only.
- Versions: `development` MINOR+1 per merge, `main` MAJOR+1 per promotion, exactly
  MAJOR.MINOR.PATCH, mirrored in the three `tracedeck/**/package.json` and `CHANGELOG.md`.
  Every bump writes the release surfaces (kb project + org release logs, project + global memory).
- Never merge before Codex review of the PR head has posted and its findings are addressed.
- Private CA: Windows schannel curl needs `--ssl-no-revoke` (no CRL); clients trust
  `~/.agentography/certs/ca.pem` (same file on both hosts; CN `agentography OTel gateway CA`).
- agy (Antigravity CLI) has no native OTLP (antigravity-cli#366, open); spans come only from
  the hook. Token usage is not in the hook payload; it is read from the conversation
  transcript. agy `input_tokens` excludes cache reads.
- Gemini CLI is retired (2026-06-18); do not wire it.
- `adagio.local` resolves to many A records on adagio itself (link-local, WSL vEthernet, VPN);
  PowerShell `Invoke-WebRequest` takes ~4 s per call, curl ~0.3 s. Name-resolution fix is open.
- The tracedeck app reads trace dirs only; it never writes them. Never delete trace data
  without the user's decision.

- tracedeck UI and API share host port **14551** (container 14550); there is no host listener on 14550.
- Never probe `GET /api/stream` without `session=`/`since=` against production: it replays every
  session (110 MB in 6 s) and freezes the server for about 48 s (self-recovers, no restart).

## 2026-12-21
- Correction to the 2026-12-08 version rule: the org rule since then is PATCH+1 per task merge into
  `development` (`build_stamp.py --prepare-merge`, then `--tag`), CHANGELOG in Keep a Changelog 1.1.0
  with commit sub-bullets. 0.8.1 followed it. The three `tracedeck/**/package.json` must match.
- Every script is ONE Python file for every OS (uv `--script`, PEP 723, argparse, short + long
  switches, no positionals). No new `.sh`/`.ps1`; port existing ones when substantially changed
  (supersedes the "`.ps1`/`.sh` twins" rule in the old handoff).
- In Claude Code an OTel trace is ONE prompt turn (`claude_code.interaction` root span). The whole
  conversation is `session.id`. It survives resume and compaction; only /clear mints a new one.
- Claude captures carry no trace_id. Tempo has traces only since 2026-12-20 09:32Z.
- The facsimile source of truth is the native transcript (`raw/transcript.jsonl` +
  `raw/subagents/*`). Its parentUuid chain is complete; compaction links through `logicalParentUuid`.
- Every capture currently shows twice: the legacy trace-capture sink and the tracecap sink.
- The stream plane (`eventstream.py`, kind `stream`, stream tailer) is dead: 0 `eventstream.jsonl`
  files in the sink.
- The kb SSoT for this project is `projects/agentography/`. Notes elsewhere on the topic are
  deprecated. Never cite or edit a note with a `⛔ DEPRECATED` banner.
- Every run is recorded in the kb run ledger. The owner calls this mandatory, because it has
  been skipped before.

## 2026-12-21 (0.8.3)
- The watcher's stat polling keeps libuv's 4 file threads saturated in the app container. Anything
  that uses async fs there stalls (static files took 55 s). Read synchronously in bounded slices, or
  from memory (`webRoot.ts`).
- Check a deploy in a real browser, not only with curl: the first 0.8.3 deploy served a valid
  `/api/sessions` that the client's zod schema rejected, so the UI was empty.
- `tracedeck/.env` needs `TRACEDECK_IDLE_AFTER_MS`; the server does not start without it.
- Grafana is on 14552 (was 4350).
