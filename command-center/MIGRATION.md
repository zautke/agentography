# TraceDeck migration register

Baseline from the 2026-12-20 project inventory at `5b27ed1`. Paths are relative to the historical web source. Entries track behavior at that revision. See the README for later branch changes. Keep means retain behavior. Translate means compose existing system controls. Port and Fill identify shared design-system work. Reject applies to the new client only.

| ID | Baseline | Source | Decision | Target |
|---|---|---|---|---|
| A1 | Header brand + nav (Sessions, Grafana) | App.tsx:28-35 | Translate | Toolbar, Link and Breadcrumbs, keep Grafana deep links |
| A2 | ConnectionBadge | shared/ConnectionBadge.tsx:17; App.tsx:37 | Translate | StatusDot with text for connecting, live, reconnecting and offline |
| A3 | Routes `/`, `/session/:sessionKey`, `/grafana` | App.tsx:41-45 | Adapt | Preserve old links through a route resolver with a scoped selection |
| A4 | Bootstrap probe | lib/bootstrap.ts:21 | Keep | Report transport and data freshness separately |
| A5 | Mock stream + fixtures | lib/mockStream.ts, lib/mockFixtures.ts | Isolate | Deterministic replay tests only, never silently substitute demo data |
| A6 | Scoped SSE per viewed session | lib/sessionStream.ts:10; lib/sse.ts:22 | Keep | One scoped subscription, close on navigation |
| A7 | Composite session key | lib/sessionKey.ts:9-21 | Keep | Include emitter and project, preserve source aliases |
| A8 | Per-session zustand store registry | stores/registry.ts:12; stores/sessionStore.ts:121 | Adapt | Explicit eviction and unsubscribe for inactive sessions |
| A9 | Event cap 6000, head trimmed | sessionStore.ts:13,179,183 (server mirrors: server/src/sessions.ts:99) | Reject | Window the render cache, page durable history without truncating it |
| A10 | No seq dedupe on ingest | sessionStore.ts:171-178 | Reject | Apply identity and cursor checks before reducing events |
| A11 | Grafana page | routes/GrafanaPage.tsx:8-23 | Adapt | Open scoped Grafana views, remove fixed iframe host |
| A12 | Unused deps shiki 4.3.1, uplot 1.6.32 | package.json:19-20 | Reject | No unused dependency carried into client |
| L1 | 4 s REST poll | SessionList.tsx:176-201 | Adapt | Pause background refresh when hidden and cancel stale requests |
| L2 | 30 s relative-time tick | :153-156 | Keep | One shared clock, expose absolute time |
| L3 | `/` focuses search | :159-168 | Translate | SearchField and Keyboard, suppress shortcuts while typing |
| L4 | View mode linear / grouped | :343 | Translate | ToggleButtonGroup with saved mode |
| L5 | Group sort recent / alpha | :345, :256-261 | Translate | Menu with stable ties |
| L6 | Group collapse, persisted | :268-275, :436-457 | Translate | NavigationTree with scoped expanded keys |
| L7 | Filter sink all/tracecap/legacy | :348 | Translate | Select plus source tags |
| L8 | Filter live only | :354 | Translate | Switch and connection state label |
| L9 | Filter agent kind (only when >1 kind) | :361-368 | Translate | ComboBox using actual emitter inventory |
| L10 | Filter started all/today/7d | :369 | Translate | DateRangePicker for started range |
| L11 | Filter active all/1h/24h | :375 | Translate | DateRangePicker for last activity |
| L12 | Filter no-noise (<5 events) | :381, :16 | Adapt | Explicit threshold, show excluded count |
| L13 | Search project name or sessionId | :388, :109-112 | Extend | SearchComboBox for identifiers, distinct indexed search scopes |
| L14 | "hiding N · clear" | :396-407 | Translate | Text and Button clear filters |
| L15 | Prefs persisted (`tracedeck.sessionList.prefs.v1`, search excluded) | :65-88, :136-150 | Keep | Version preferences, exclude query text |
| L16 | Sortable Started / Last / Events, arrows, live pinned first | :213-230, :417-419 | Translate | Table sort descriptors, keep focused row stable on live resort |
| L17 | Row: status dot (pulse live), project, sink badge, started, last (relative + abs tooltip) | :287-317 | Translate | StatusDot, TagGroup and Tooltip with absolute timestamp |
| L18 | Events column | :317 | Translate | Table.Cell with actual event count |
| L19 | Agents column | :24-27, :319 | Translate | Table.Cell with distinct agents |
| L20 | Live row accent border | :296 | Adapt | Tokenized status with text equivalent |
| L21 | Group header aggregates (count, live, latest, events sum) | :436-456 | Keep | Aggregate before virtualizing children |
| L22 | Empty state with sink paths | :325-338 | Adapt | Distinguish empty source from unreachable collector |
| L23 | "no sessions match filters" | :423-430 | Translate | SearchField clear and filter reset |
| L24 | Row click → `/session/<encoded key>` | :290-294 | Adapt | Link to canonical route, preserve Back state |
| S1 | "← Sessions" back | SessionPage.tsx:50-58 | Translate | Breadcrumbs and Link |
| S2 | Raw session key in header | :59 | Adapt | Conversation title first, CopyButton for source key |
| S3 | Lanes / Timeline toggle | :60-67 | Extend | Tabs for transcript, lanes, timeline and waterfall |
| S4 | MarkerTimeline | MarkerTimeline.tsx:18-57 | Port | Shared time scale with accessible marker links |
| S5 | ActivityStrip | ActivityStrip.tsx:17-77 | Port | Density buckets with keyboard-selectable ranges |
| S6 | EventLane (depth 0 only) | EventLane.tsx:11-49 | Replace | Nested lanes with explicit parent and orphan markers |
| S7 | Virtualized Lane | shared/Lane.tsx:40-129 | Translate | Virtualizer with measured stable rows and anchor recovery |
| S8 | Follow state machine | Lane.tsx:64-70, :78-87; sessionStore.ts:140-150 | Keep | Pause on manual scroll or selection, resume explicitly |
| S9 | "● N new — Jump to live" | Lane.tsx:118-126 | Translate | Button counts unseen turns once, announce politely |
| S10 | Scrub scroll-to-seq (center) | Lane.tsx:72-76 | Adapt | Locate immutable record before scrolling |
| S11 | Row shell: clock, #seq, tint, selected outline | Rows.tsx:19-40 | Translate | GridList with time, ordinal, state and accessible selection |
| S12 | TextRow | Rows.tsx:47-53 | Port | Message parts through MarkdownRenderer and CodeBlock |
| S13 | ThinkingBlockRow | Rows.tsx:55-82 | Port | Disclosure for recorded, displayable reasoning only |
| S14 | ToolRow | Rows.tsx:124-151 | Port | Tool invocation keyed to result, timing and status |
| S15 | TaskCardRow | Rows.tsx:153-184 | Port | Child-run link with state and parent return |
| S16 | AttachmentRow | Rows.tsx:84-100 | Port | Attachment metadata and type-safe preview |
| S17 | SystemRow | Rows.tsx:116-122 | Translate | Text plus severity and source |
| S18 | MarkerRow divider | Rows.tsx:102-114 | Translate | Separator and timestamp |
| S19 | NOT rendered: bare user prompts | laneItems.ts:65-68 | Fill | Render user prompts as first-class messages |
| S20 | NOT rendered: `kind:"stream"` events | laneItems.ts:23-70 (no branch; type dashEvent.ts:44) | Fill | Fold captured deltas, label snapshots without token timing |
| S21 | NOT rendered inline: tool results, errors | Inspector only; error = red dot | Fill | Inline output, failed, cancelled and incomplete states |
| S22 | Inspector panel, fixed 360 px, conditional tabs | Inspector.tsx:16-97, :42-48 | Replace | Responsive Sheet or adjacent panel with Tabs |
| S23 | Payload tab (tool_input / tool_response JSON tree) | Inspector.tsx:99-120 | Translate | Disclosure tree, paginate large values |
| S24 | Raw tab + Copy | Inspector.tsx:122-138 | Translate | CodeBlock with CopyButton and original source pointer |
| S25 | Artifacts tab + preview (image / text ≤20 000 chars / binary) + Download | Inspector.tsx:147-230; lib/artifacts.ts; lib/useSessionArtifacts.ts | Adapt | Preserve preview limit, explicit truncation and original download |
| S26 | Subagent tab "Open subagent lane" | Inspector.tsx:83-93 | Translate | Link to child run with retained selection |
| S27 | AgentLanes slide-over stack, back/close, "Waiting for subagent transcript…" | AgentLanes.tsx:16-62; SessionPage.tsx:24-30,87-96 | Adapt | Sheet and Breadcrumbs, waiting, missing and retry states |
| S28 | Per-agent follow state | AgentLanes.tsx:74,83-90 | Keep | Key follow position by conversation and child |
| S29 | Waterfall | Waterfall.tsx:26-116 | Port | Timed intervals plus equivalent Table and selection |
| S30 | Shared selection (event seq / toolcall) | sessionStore.ts:8-11,149 | Replace | Composite source record key, tool id secondary, never global sequence |
