# Archive

Design history that no longer describes live behavior. Nothing here was deleted;
files moved with `git mv`, so `git log --follow` still works.

## blackboard/tracedeck/

The 2026-07 multi-agent design blackboard for TraceDeck V1, one folder per phase.

| Phase | Content |
|---|---|
| `phase-1/` | Research memos (frontend, Grafana, OTel), sources, unknowns, overseer verdict. |
| `phase-2/` | Architecture, ADRs (capture port, Grafana, hook migration), task DAG, UX plan, design tokens, env SSoT, OTel env matrix, dashboards plan, and `contracts/` (adapter schema, SSE protocol). |
| `phase-3/` | Build notes, e2e smoke, Grafana evidence, cutover and rollback runbook, overseer verdict. |
| `phase-4/` | Correctness, performance, security and simplicity findings, fix-wave plan and notes. |
| `phase-5/` | Evidence audit, quality-gate verdicts, scope and risk audit, web remediation notes. |

Still cited from code comments (read them as reference, not as current spec):
`phase-2/contracts/adapter-schema.md`, `phase-2/contracts/sse-protocol.md`,
`phase-2/env-ssot.md`, `phase-2/design-tokens.md`, `phase-2/architecture.md`.
The old path `docs/blackboard/tracedeck/` holds only a pointer.
