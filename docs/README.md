# Documentation

Start at the [root README](../README.md): capture, then store, then view.

| Folder | Role | Contents |
|---|---|---|
| `design/` | How it is built | `trace-capture.md`: the capture design (planes, sink layout, trace points). |
| `runbooks/` | How to operate it | `tracecap-runbook.md` (install, verify, rollback, troubleshooting), `otel-content-capture-cutover.md`. |
| `continuity/` | Session hand-off state | Owned by the lead; do not edit from tasks. |
| `archive/` | History | Superseded design docs, indexed in [archive/README.md](archive/README.md). |

Per-component docs stay next to the code: [`tracecap/README.md`](../tracecap/README.md),
[`tracedeck/README.md`](../tracedeck/README.md) (agent integration manual),
[`tracedeck/grafana/README.md`](../tracedeck/grafana/README.md).
