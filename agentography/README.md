# agentography

The new project, and the single source of truth for OpenTelemetry (OTel) agent work in the org.
Shorthand: **agent UI**.

First goal: a vertical slice that collects one trace and displays it, built on the ABMEX design
system.

Everything else in this repo is a donor. Work is pulled in from the donors piece by piece, by the
extraction protocol (kb: `projects/agentography/extraction-protocols`).

| Donor | What it is |
|---|---|
| `../tracecap/` | old capture project (dead name) |
| `../tracedeck/` | old viewer project (dead name); still serves production |
| `../packages/` | shared schema and the OTel semantic map |
| `../fintech-marketplace/` | imported from zautke/fintech-marketplace |
