# agentography

Capture, store and visualize everything a coding-agent session does. One
project, three stages:

```mermaid
flowchart LR
  A["capture<br/>tracecap hooks, agy OTLP hook"] --> B["store<br/>JSONL sinks + OTel gateway<br/>(Tempo / Loki / Prometheus)"]
  B --> C["view<br/>TraceDeck UI + Grafana"]
  L["largo"] -- "trace-sync-adagio.py" --> B
```

| Path | Stage | What |
|---|---|---|
| `tracecap/` | capture | Claude Code hook capture into append-only `events.jsonl` sinks (stdlib-only Python; entry `tracecap/trace_entry.py`), the agy OTLP hook, and the largo sink tools `trace-sync-adagio.py` / `trace-prune-local.py`. |
| `tracedeck/` | store, view | Hono server + web UI (`tracedeck/server`, `tracedeck/web`), OTel gateway, Grafana LGTM, compose stack. |
| `packages/` | shared | Workspace packages shared by server and web. |
| `docs/` | | By role: `design/`, `runbooks/`, `continuity/`, `archive/`. Index: [docs/README.md](docs/README.md). |

Imported with full history from `zautke/dot-agents` (2026-12-06).

## Quick start

```powershell
# tracecap: all suites (uv resolves the test-only deps)
uv run tracecap/run_tests.py

# tracedeck: one pnpm workspace at the repo root, one lockfile
pnpm install --frozen-lockfile
pnpm run check

# stack (needs tracedeck/.env from tracedeck/.env.example); compose builds from the repo root
cd tracedeck; docker compose --env-file .env -f compose.yml up -d --build
```

Ports: TraceDeck 14551, Grafana 14552, OTLP 14317/14318/14319 (see
[tracedeck/README.md](tracedeck/README.md)). Config lives in `tracedeck/.env` only.

## Knowledge base

Hub: kb `master-kb` note `projects/agentography/agentography — Project Hub`.

## Branches

Feature work branches from `development` and returns by reviewed PR.
`main` receives only verified `development`.