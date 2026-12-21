import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { structuredPatch } from "diff";
import type { Block, ToolResultView } from "../../lib/facsimile";
import { nestedBlocks } from "../../lib/facsimile";
import { readString } from "../../lib/raw";
import { formatClock, formatDuration } from "../../lib/time";
import { Badge } from "../shared/Badge";
import { StatusDot } from "../shared/StatusDot";
import { Markdown } from "./Markdown";

const CLAMP_PX = 320;

/** Long content clamps to CLAMP_PX with "show more". */
export function Clamp({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setOverflows(el.scrollHeight > CLAMP_PX + 8);
  }, [children]);
  return (
    <div>
      <div ref={ref} style={open ? undefined : { maxHeight: CLAMP_PX, overflow: "hidden" }}>
        {children}
      </div>
      {overflows && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
          className="mt-1 text-[11px] text-[var(--color-accent-primary)] hover:underline"
        >
          {open ? "show less" : "show more"}
        </button>
      )}
    </div>
  );
}

function Pre({ text, tone = "secondary" }: { text: string; tone?: "secondary" | "error" }) {
  return (
    <pre
      className={`whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[var(--line-height-normal)] ${
        tone === "error" ? "text-[var(--color-data-failed)]" : "text-[var(--color-text-secondary)]"
      }`}
    >
      {text}
    </pre>
  );
}

function Images({ images }: { images: { mediaType: string; data: string }[] }) {
  if (images.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {images.map((img, i) => (
        <img key={i} src={`data:${img.mediaType};base64,${img.data}`} alt="" className="max-h-[320px] max-w-full rounded-[var(--border-radius-sm)] border border-[var(--color-border-primary)]" />
      ))}
    </div>
  );
}

/** Unified-diff view for Edit / MultiEdit / Write via jsdiff structuredPatch. */
export function DiffView({ file, before, after }: { file: string; before: string; after: string }) {
  const patch = useMemo(() => structuredPatch(file, file, before, after, "", "", { context: 3 }), [file, before, after]);
  return (
    <div className="overflow-auto rounded-[var(--border-radius-sm)] border border-[var(--color-border-primary)] font-mono text-[11.5px]">
      {patch.hunks.map((h, i) => (
        <div key={i}>
          <div className="bg-[var(--color-bg-tertiary)] px-2 text-[var(--color-text-tertiary)]">
            @@ -{h.oldStart},{h.oldLines} +{h.newStart},{h.newLines} @@
          </div>
          {h.lines.map((line, j) => (
            <div
              key={j}
              className={`whitespace-pre-wrap break-words px-2 ${
                line.startsWith("+")
                  ? "bg-[rgb(62_207_142/10%)] text-[var(--color-data-success)]"
                  : line.startsWith("-")
                    ? "bg-[rgb(255_92_92/10%)] text-[var(--color-data-failed)]"
                    : "text-[var(--color-text-secondary)]"
              }`}
            >
              {line}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function toolPreview(input: Record<string, unknown> | null): string {
  if (!input) return "";
  const pick = readString(input.file_path) ?? readString(input.command) ?? readString(input.description) ?? readString(input.pattern) ?? readString(input.url) ?? readString(input.query);
  if (pick) return pick;
  const first = Object.values(input)[0];
  return typeof first === "string" ? first : JSON.stringify(input).slice(0, 120);
}

function ToolInput({ name, input }: { name: string | null; input: Record<string, unknown> | null }) {
  if (!input) return null;
  const file = readString(input.file_path) ?? "";
  if (name === "Edit" && typeof input.old_string === "string" && typeof input.new_string === "string") {
    return <DiffView file={file} before={input.old_string} after={input.new_string} />;
  }
  if (name === "MultiEdit" && Array.isArray(input.edits)) {
    return (
      <div className="flex flex-col gap-1">
        {input.edits.map((ed, i) => {
          const e = ed as { old_string?: unknown; new_string?: unknown };
          return <DiffView key={i} file={file} before={typeof e.old_string === "string" ? e.old_string : ""} after={typeof e.new_string === "string" ? e.new_string : ""} />;
        })}
      </div>
    );
  }
  if (name === "Write" && typeof input.content === "string") return <DiffView file={file} before="" after={input.content} />;
  if (name === "Bash" && typeof input.command === "string") return <Pre text={`$ ${input.command}`} />;
  return <Pre text={JSON.stringify(input, null, 2)} />;
}

function ToolResult({ result }: { result: ToolResultView }) {
  return (
    <div className="mt-1.5">
      {result.text && <Pre text={result.text} tone={result.isError ? "error" : "secondary"} />}
      <Images images={result.images} />
    </div>
  );
}

export interface BlockViewProps {
  block: Block;
  selected: boolean;
  open: boolean;
  showMeta: boolean;
  onSelect: (key: string) => void;
  onToggle: (key: string) => void;
  /** The session's selected step key; only sidechain blocks read it, to
   *  highlight a nested step. */
  selectedKey?: string | null;
}

function Shell({ block, selected, onSelect, children, tone }: { block: Block; selected: boolean; onSelect: (k: string) => void; children: ReactNode; tone?: string }) {
  return (
    <div
      id={`step-${block.key}`}
      onClick={() => onSelect(block.key)}
      className={`mx-3 my-1 cursor-pointer rounded-[var(--border-radius-md)] border px-3 py-2 ${
        selected ? "border-[var(--color-border-focus)]" : "border-transparent hover:border-[var(--color-border-primary)]"
      } ${tone ?? ""}`}
    >
      {children}
    </div>
  );
}

function Head({ children, ts }: { children: ReactNode; ts: string | null }) {
  return (
    <div className="mb-1 flex items-center gap-2 text-[11px] text-[var(--color-text-tertiary)]">
      {children}
      {ts && <span className="ml-auto font-mono">{formatClock(ts)}</span>}
    </div>
  );
}

function Fold({ open, label, onToggle }: { open: boolean; label: ReactNode; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className="flex items-center gap-1.5 text-[12px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
    >
      <span className="w-3 text-[var(--color-text-tertiary)]">{open ? "▾" : "▸"}</span>
      {label}
    </button>
  );
}

export const BlockView = memo(function BlockView({ block, selected, open, showMeta, onSelect, onToggle, selectedKey }: BlockViewProps) {
  const toggle = () => onToggle(block.key);
  const anchor = <span id={`r-${block.uuid}`} />;
  switch (block.kind) {
    case "user":
      return (
        <Shell block={block} selected={selected} onSelect={onSelect} tone="bg-[var(--color-bg-secondary)]">
          {anchor}
          <Head ts={block.ts}>
            <Badge tone="accent">you</Badge>
          </Head>
          <Clamp>
            <div className="whitespace-pre-wrap break-words text-[13px] text-[var(--color-text-primary)]">{block.text}</div>
          </Clamp>
          <Images images={block.images} />
        </Shell>
      );
    case "text":
      return (
        <Shell block={block} selected={selected} onSelect={onSelect}>
          {anchor}
          <Clamp>
            <Markdown text={block.text} />
          </Clamp>
        </Shell>
      );
    case "thinking":
      return (
        <Shell block={block} selected={selected} onSelect={onSelect}>
          {anchor}
          <Fold open={open} onToggle={toggle} label={<Badge tone="thinking">{block.redacted ? "redacted thinking" : "thinking"}</Badge>} />
          {open && (
            <div className="mt-1 border-l-2 border-[var(--color-lane-thinking-border)] pl-3 text-[12px] italic text-[var(--color-text-secondary)]">
              {block.redacted ? "[redacted thinking — signed, not readable]" : <Clamp><div className="whitespace-pre-wrap">{block.text}</div></Clamp>}
            </div>
          )}
        </Shell>
      );
    case "tool": {
      const r = block.result;
      const status = r ? (r.isError ? "failed" : "success") : "running";
      const ms = r?.ts && block.ts ? Date.parse(r.ts) - Date.parse(block.ts) : null;
      return (
        <Shell block={block} selected={selected} onSelect={onSelect} tone="bg-[var(--color-lane-tool-bg)]">
          {anchor}
          <div className="flex items-center gap-2">
            <Fold open={open} onToggle={toggle} label={<StatusDot status={status} pulse={status === "running"} />} />
            <Badge tone="tool">{block.name ?? "tool result"}</Badge>
            <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-[var(--color-text-secondary)]">{toolPreview(block.input)}</span>
            {ms !== null && Number.isFinite(ms) && <span className="font-mono text-[11px] text-[var(--color-text-tertiary)]">{formatDuration(ms)}</span>}
          </div>
          {open && (
            <div className="mt-2">
              <Clamp>
                <ToolInput name={block.name} input={block.input} />
              </Clamp>
              {r && (
                <Clamp>
                  <ToolResult result={r} />
                </Clamp>
              )}
            </div>
          )}
          {!open && r?.isError && <div className="mt-1 truncate font-mono text-[11px] text-[var(--color-data-failed)]">{r.text.split("\n")[0]}</div>}
        </Shell>
      );
    }
    case "compaction":
      return (
        <div id={`step-${block.key}`} onClick={() => onSelect(block.key)} className="mx-3 my-3 flex cursor-pointer items-center gap-3 text-[11px] uppercase tracking-[var(--letter-spacing-wide)] text-[var(--color-status-warning)]">
          {anchor}
          <span className="h-px flex-1 bg-[var(--color-status-warning)]/40" />
          context compacted{block.trigger ? ` (${block.trigger})` : ""}
          <span className="h-px flex-1 bg-[var(--color-status-warning)]/40" />
        </div>
      );
    case "summary":
      return (
        <Shell block={block} selected={selected} onSelect={onSelect}>
          {anchor}
          <Fold open={open} onToggle={toggle} label="compaction summary" />
          {open && (
            <div className="mt-1">
              <Clamp>
                <Markdown text={block.text} />
              </Clamp>
            </div>
          )}
        </Shell>
      );
    case "sidechain":
      return (
        <Shell block={block} selected={selected} onSelect={onSelect} tone="border-l-2 !border-l-[var(--color-accent-primary)]">
          {anchor}
          <Fold
            open={open}
            onToggle={toggle}
            label={
              <>
                <Badge tone="accent">subagent</Badge>
                <span className="font-mono text-[11px]">{block.agentId}</span>
                <span className="text-[11px] text-[var(--color-text-tertiary)]">{block.records.length} records</span>
              </>
            }
          />
          {open && <Sidechain block={block} showMeta={showMeta} selectedKey={selectedKey ?? null} onSelect={onSelect} />}
        </Shell>
      );
    case "meta":
      return (
        <Shell block={block} selected={selected} onSelect={onSelect}>
          {anchor}
          <Fold open={open} onToggle={toggle} label={<span className="font-mono text-[11px] text-[var(--color-text-tertiary)]">meta · {block.label}</span>} />
          {open && (
            <Clamp>
              <Pre text={JSON.stringify(block.record.raw, null, 2)} />
            </Clamp>
          )}
        </Shell>
      );
    case "raw":
      return (
        <Shell block={block} selected={selected} onSelect={onSelect}>
          {anchor}
          <Head ts={block.ts}>
            <Badge>raw record</Badge>
            <span>{block.record.type ?? "unknown type"}</span>
          </Head>
          <Clamp>
            <Pre text={JSON.stringify(block.record.raw, null, 2) ?? String(block.record.raw)} />
          </Clamp>
        </Shell>
      );
  }
});

/** A subagent's records, built only once its block is opened (lazy nesting). */
/** Selection goes through the session-level `onSelect` (URL `?step=`, then
 *  the StepInspector), with keys namespaced by `nestedBlocks`. */
function Sidechain({
  block,
  showMeta,
  selectedKey,
  onSelect,
}: {
  block: Extract<Block, { kind: "sidechain" }>;
  showMeta: boolean;
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  const inner = useMemo(() => nestedBlocks(block, showMeta), [block, showMeta]);
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set());
  const onToggle = (k: string) =>
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  return (
    <div className="mt-2 border-l border-[var(--color-border-primary)]" onClick={(e) => e.stopPropagation()}>
      {inner.map((b) => (
        <BlockView key={b.key} block={b} selected={selectedKey === b.key} open={openKeys.has(b.key)} showMeta={showMeta} onSelect={onSelect} onToggle={onToggle} />
      ))}
    </div>
  );
}
