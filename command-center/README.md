# Agentography command center

Design and reuse audit · 2026-12-21 · proposed · no runtime shipped

An operator sees a latency spike, opens the slow trace, finds the tool call that stalled, then reads the corresponding exchange and logs. Back returns to the same time range and filters. A second operator can open that same selection by link.

## Boundary

Build a third client in `command-center/` beside `tracecap/` and `tracedeck/`. Reuse the collector, server and canonical mapping from `packages/schema/` when the consolidation branch lands. Development at 28c3347 lacks that package. Keep TraceDeck usable throughout. Extending its screens in place would couple the migration to two moving branches. A separate ingestion stack would duplicate capture and reconciliation.

The [66-row migration register](MIGRATION.md) tracks baseline controls, source locations and disposition. Later evidence comes from the web audit at e577594, server audit at 2692d64, schema merge b3c3c1c and design system bfbe1ef. The later web commits ad688f0 and 4402f94 cover failed loads, nested selection and stale cursors. Server 4746397 binds cursors to sources and merges resumed tails. These are branch findings, not deployment evidence.

## Investigation flow

- **Overview.** One time range, project, agent, host and source scope. Show active conversations, failed tools, duration percentiles, token usage and ingest lag. Every value shows units and sample count. Missing data stays unknown. Compare rates over equal intervals. Compute percentiles from distributions, never by averaging per-agent percentiles.
- **Conversations.** Project → Conversation → Turn → Step. Keep grouped and linear navigation, sibling menus, filters, hidden counts, command palette and existing keyboard shortcuts. Transcript is the default. Lanes, timeline and waterfall preserve selection. The inspector offers payload, original record, artifacts, timing, usage and child runs. On narrow screens it becomes a sheet and returns focus on close.
- **Signals.** Metrics open a trace via an exemplar. Without one, offer a filtered list of candidate traces. Events show named occurrences and attributes. Logs show severity, service, timestamp and body. Trace and span identifiers link exact records. Time proximity alone never asserts a match. Preserve original and observed timestamps.
- **Search.** Exact identifiers bypass ranking. Full text supports phrases and scoped filters. Semantic search finds related turns. Hybrid mode fuses independent rankings by reciprocal rank, collapses chunks by source message, and exposes match type and excerpt. Apply identical access and scope filters before each ranking. Separate embedding spaces by model and dimension. If vectors are unavailable, flag full-text fallback and retain the query. Open the matching step in context, with Back restoring result position.

## Reuse the system

| Donor | Keep | Required change |
|---|---|---|
| tracecap and legacy adapters, SessionRegistry | Source provenance, scoped replay, abort handling, yielding during backlog | Reconcile duplicate presentations without removing raw records. Keep legacy capture until parity. Retain tracecap name. Do not resurrect the retired stream plane. |
| Transcript index, facsimile pages, navStore | Source-bound cursor, buffered live arrivals, record identity | Load around the target. Bound inactive caches and pending queues. Recover overflow from durable history. |
| SessionPage, LensBody, Sidebar | Route coordination, explicit lens switch, roving tree focus | Separate presentation from route and store. Key scroll state by conversation and child. Test identical turn numbers across sessions. |
| Transcript, BlockView, AgentLanes | Measured virtualization, folded blocks, nested task navigation, independent follow | Preserve anchor on prepend and expansion. Pause on scroll-away. Count unseen turns once. Announce status changes without reading every delta. |
| Existing Grafana, Tempo, Loki and Prometheus | Signal stores, collector, linked drill-down | Add scoped server queries. Baseline file reader alone cannot supply correlated metrics or logs. Remove fixed iframe addresses. Resolve service endpoints from environment. |
| Existing backpressure work | Scoped stream, incremental writes, disconnect handling | Track watcher failures, restart with backoff, cap queues, resume from confirmed positions. Never treat a reconnect as proof of completeness. |

### Conversation contract

Use one projection for replay and live data. Preserve the original record and its source locator. A source-scoped conversation key is distinct from trace identity. A turn may span several traces. Join on recorded identifiers and the canonical mapping. Preserve unmatched rows with an explanation.

1. Subscribe with a scoped cursor and obtain a consistent historical boundary. Buffer later records while paging. Deduplicate by stable source identity, never text or a bare sequence number.
2. On stale cursor, invalidate only that source snapshot, refetch and restore the selected record. On gaps, expose the missing interval, fetch history and resume. An incomplete tool call remains pending or interrupted.
3. Map compatible events to `@abmex/ai` TurnStreamEvent and TurnFolder. Keep provider-specific and unknown parts alongside the projection. Pair parallel tools by scoped call identifier. Render user, assistant, system, available reasoning, tool input and output, errors, attachments, child runs, usage and stop reason. Render captured content only. Snapshots have no invented token timing.
4. Chat and Raw share selection. Replaying records must never invoke a model, execute a tool or append a duplicate source event. Separate paused, catching up, live, ended and disconnected states.

## Design system ownership

Registry lookup returned `@abmex/ui-v2` 0.0.20 and `@abmex/ai` 0.0.1. Verify imports against built packages before acceptance. Source directories do not prove published exports.

| Surface | Existing building blocks | Shared work proposed |
|---|---|---|
| Navigation and filters | NavigationTree, Virtualizer, Breadcrumbs, Menu, SearchField, DateRangePicker, TagGroup, Tabs | Compose in client. Keep routes, query state and shortcuts there. |
| Transcript | MarkdownRenderer, CodeBlock, Disclosure, CopyButton, StatusDot | Port legacy ChatBubble, MessageList and ToolRow behavior into controlled ConversationTranscript, MessagePart and ToolCall views. Accept parts, selection, follow state and callbacks. |
| Evidence | Table, ResizableTableContainer, Sheet, GridList, Tooltip | Compose event and log tables. Add reusable TimeRangeChart and SpanWaterfall with shared time domain, selected interval, keyboard navigation and equivalent tabular data. |
| Metrics | Meter, ProgressBar, Text | Use meters for bounded values only. Chart points carry time, value, unit and optional exemplar. Gaps remain gaps. |
| Results | SearchComboBox, ListBox, TagGroup | Check existing search-result-card branch before creating a card. Support highlights as safe text ranges, provenance and activation. |

All new visual controls belong in `packages/ui-v2` with typed public exports, system tokens, icons, focus states and package tests. Port ideas from legacy `@abmex/ui`, never import it into the client. Keep telemetry parsing, persistence, routes and query engines out of visual components. The artificial intelligence package supplies turn semantics. Its client log is not the organization's trace store.

## Evidence required before migration

- Replaying a stored turn and consuming its live parts produce the same final ordered content, tool links and usage. Exercise concurrent tools, cancellation, missing parents, unknown events and unavailable content.
- Duplicate delivery, source rotation, stale cursor, reconnect during paging and a slow subscriber produce no missing or repeated durable rows. Test watcher failure and client abort. Report the existing TD-M1 through TD-M9 ledgers when their subsystems run.
- Verify scroll anchoring with long Markdown, delayed attachments and over 6,000 rows. Switch between equal turn numbers. Navigate and return by keyboard. Confirm live count, raw copy, narrow layout and visible focus.
- Test exact, lexical, semantic and hybrid retrieval on judged queries. Report recall at 10, reciprocal rank, 95th percentile latency, index lag and fallback rate. Cross-scope results must be zero. No external embedding spend without approval.
- Build packages and consumer, inspect actual package exports, rebuild healthy services, exercise real Chrome flows with before/after screenshots, check console and record the run. No release claim until those checks pass.

## Research and tools

Checked 2026-12-21. [OpenTelemetry attribute registry](https://opentelemetry.io/docs/specs/semconv/registry/attributes/gen-ai/) and [tool execution conventions](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/execute-tool.md) inform optional conversation identity. [Grafana correlation](https://grafana.com/docs/grafana/latest/visualizations/simplified-exploration/traces/concepts/telemetry/) and [trace-to-logs source](https://github.com/grafana/grafana/blob/245bff35ca89776c537c1ed55b659210c4298789/packages/grafana-o11y-ds-frontend/src/TraceToLogs/TraceToLogsSettings.tsx) inform drill-downs. [Streaming data](https://ai-sdk.dev/docs/ai-sdk-ui/streaming-data) informs part updates. [pgvector hybrid search](https://github.com/pgvector/pgvector#hybrid-search) informs retrieval design.

Local skills include extracting-reusable-components. Braisenly fe 2.0.0 includes extract-abmex-components, design-tokens, information-architecture, better-accessibility, design-review and browser-cert. Its manifest lists Chrome DevTools, Mermaid, Next DevTools, Playwright, Puppeteer and shadcn. Available session tools include Chrome DevTools, HeroUI React and Next DevTools. Use design-system sources for visual decisions. Plugin inventory does not establish runtime availability.

Source record includes the agentography project hub, approved December overhaul decisions, historical web and server inventories, live usability audit, semantic mapping inventory, stored-byte replay study and the three bounded Luna high-effort audits. The 146-note project snapshot included historical material. Current branch evidence takes precedence for implementation status.
