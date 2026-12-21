import type { FacsimileRecord } from "./api";
import { readBool, readObject, readString } from "./raw";

/** Maps verbatim Claude Code transcript records onto transcript blocks (W5).
 *  Pure and total: every record lands in exactly one block (meta ones only
 *  hidden behind the "show meta records" toggle), and an unexpected shape
 *  becomes a `raw` block rather than an exception. */

export interface ToolResultView {
  uuid: string;
  ts: string | null;
  isError: boolean;
  text: string;
  images: { mediaType: string; data: string }[];
  raw: unknown;
}

interface Base {
  key: string;
  uuid: string;
  turnId: string | null;
  ts: string | null;
}

export type Block =
  | (Base & { kind: "user"; text: string; images: { mediaType: string; data: string }[] })
  | (Base & { kind: "text"; text: string })
  | (Base & { kind: "thinking"; text: string; redacted: boolean })
  | (Base & { kind: "tool"; toolUseId: string; name: string | null; input: Record<string, unknown> | null; result: ToolResultView | null })
  | (Base & { kind: "compaction"; trigger: string | null })
  | (Base & { kind: "summary"; text: string })
  | (Base & { kind: "sidechain"; agentId: string; records: FacsimileRecord[] })
  | (Base & { kind: "meta"; label: string; record: FacsimileRecord })
  | (Base & { kind: "raw"; record: FacsimileRecord });

export interface BuildOptions {
  showMeta: boolean;
  /** Nest sidechain (subagent) records as one foldable block per agentId.
   *  False when building the inside of such a block. */
  nestSidechains: boolean;
}

/** Identity of a turn navigation: clearing the selection, or going from a
 *  step back to its turn, is a new one, so choosing the same turn again
 *  scrolls again; moving between steps of one turn is not. */
export function turnNavKey(turn: string | null, step: string | null): string | null {
  return turn === null ? null : `${step === null ? "turn" : "step"}:${turn}`;
}

/** The block j/k (`turnwise` false) or J/K (true) moves to from the selected
 *  step or, with only a turn selected, from that turn. */
export function navTarget(
  blocks: readonly Block[],
  starts: ReadonlyMap<string, number>,
  at: { stepIndex: number; turn: string | null },
  d: number,
  turnwise: boolean,
): Block | null {
  const clamp = (i: number, n: number): number => Math.min(n - 1, Math.max(0, i));
  if (!turnwise) {
    const i = at.stepIndex >= 0 ? at.stepIndex + d : (starts.get(at.turn ?? "") ?? 0);
    return blocks[clamp(i, blocks.length)] ?? null;
  }
  const ids = [...starts.keys()];
  const pos = ids.indexOf(blocks[at.stepIndex]?.turnId ?? at.turn ?? "");
  const idx = starts.get(ids[clamp(pos + d, ids.length)] ?? "");
  return idx === undefined ? null : (blocks[idx] ?? null);
}

/** A MultiEdit call's edits, or null when any entry is not a pair of strings
 *  (the caller then shows the raw input). */
export function multiEdits(value: unknown): { old_string: string; new_string: string }[] | null {
  if (!Array.isArray(value)) return null;
  const out: { old_string: string; new_string: string }[] = [];
  for (const entry of value) {
    const e = readObject(entry);
    if (typeof e?.old_string !== "string" || typeof e.new_string !== "string") return null;
    out.push({ old_string: e.old_string, new_string: e.new_string });
  }
  return out;
}

const META_TYPES = new Set(["attachment", "file-history-snapshot", "summary", "progress", "queue-operation", "custom-title"]);

function contentOf(raw: Record<string, unknown>): unknown {
  return readObject(raw.message)?.content;
}

function imageOf(b: Record<string, unknown>): { mediaType: string; data: string } | null {
  const src = readObject(b.source);
  if (!src || src.type !== "base64") return null;
  const data = readString(src.data);
  return data ? { mediaType: readString(src.media_type) ?? "image/png", data } : null;
}

function resultView(uuid: string, ts: string | null, b: Record<string, unknown>): ToolResultView {
  const images: ToolResultView["images"] = [];
  let text = "";
  if (typeof b.content === "string") text = b.content;
  else if (Array.isArray(b.content)) {
    const parts: string[] = [];
    for (const c of b.content) {
      const cb = readObject(c);
      if (!cb) continue;
      if (cb.type === "text") parts.push(readString(cb.text) ?? "");
      else if (cb.type === "image") {
        const img = imageOf(cb);
        if (img) images.push(img);
      }
    }
    text = parts.join("\n");
  }
  return { uuid, ts, isError: readBool(b.is_error) === true, text, images, raw: b };
}

export function buildBlocks(records: readonly FacsimileRecord[], opts: BuildOptions): Block[] {
  const out: Block[] = [];
  const toolByUseId = new Map<string, Extract<Block, { kind: "tool" }>>();
  const sidechainByAgent = new Map<string, Extract<Block, { kind: "sidechain" }>>();
  const seen = new Map<string, number>();

  const keyOf = (base: string): string => {
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}#${n}`;
  };

  for (const rec of records) {
    const base = { uuid: rec.uuid, turnId: rec.turnId ?? null, ts: rec.ts ?? null };
    try {
      if (opts.nestSidechains && rec.isSidechain && rec.agentId) {
        const group = sidechainByAgent.get(rec.agentId);
        if (group) group.records.push(rec);
        else {
          const g = { ...base, kind: "sidechain" as const, key: keyOf(`sc-${rec.agentId}`), agentId: rec.agentId, records: [rec] };
          sidechainByAgent.set(rec.agentId, g);
          out.push(g);
        }
        continue;
      }

      const raw = readObject(rec.raw);
      if (!raw || rec.type === "malformed") {
        out.push({ ...base, kind: "raw", key: keyOf(`raw-${rec.uuid}`), record: rec });
        continue;
      }
      const type = rec.type ?? readString(raw.type);

      if (type === "system" && raw.subtype === "compact_boundary") {
        const trigger = readString(readObject(raw.compactMetadata)?.trigger);
        out.push({ ...base, kind: "compaction", key: keyOf(`cb-${rec.uuid}`), trigger });
        continue;
      }
      if (raw.isCompactSummary === true) {
        const c = contentOf(raw);
        const text = typeof c === "string" ? c : JSON.stringify(c);
        out.push({ ...base, kind: "summary", key: keyOf(`cs-${rec.uuid}`), text });
        continue;
      }
      if (rec.role === "meta" || raw.isMeta === true || type === "system" || (type !== null && META_TYPES.has(type))) {
        if (opts.showMeta) {
          const label = [type, readString(raw.subtype)].filter(Boolean).join(" · ") || "meta";
          out.push({ ...base, kind: "meta", key: keyOf(`meta-${rec.uuid}`), label, record: rec });
        }
        continue;
      }

      const content = contentOf(raw);
      // An entry no block can show (malformed, or a type this build does not
      // know) adds one raw block for the record: nothing drops silently.
      let unshown = false;
      const pushUnshown = (): void => {
        if (unshown) out.push({ ...base, kind: "raw", key: keyOf(`raw-${rec.uuid}`), record: rec });
      };
      if (type === "user") {
        if (typeof content === "string") {
          out.push({ ...base, kind: "user", key: keyOf(`u-${rec.uuid}`), text: content, images: [] });
          continue;
        }
        if (!Array.isArray(content)) throw new Error("user content");
        const texts: string[] = [];
        const images: { mediaType: string; data: string }[] = [];
        for (const item of content) {
          const b = readObject(item);
          if (!b) unshown = true;
          else if (b.type === "tool_result") {
            const id = readString(b.tool_use_id) ?? `orphan-${rec.uuid}`;
            const view = resultView(rec.uuid, base.ts, b);
            const tool = toolByUseId.get(id);
            if (tool) tool.result = view;
            else
              out.push({ ...base, kind: "tool", key: keyOf(`t-${id}`), toolUseId: id, name: null, input: null, result: view });
          } else if (b.type === "text") texts.push(readString(b.text) ?? "");
          else if (b.type === "image") {
            const img = imageOf(b);
            if (img) images.push(img);
            else unshown = true;
          } else unshown = true;
        }
        if (texts.length || images.length) {
          out.push({ ...base, kind: "user", key: keyOf(`u-${rec.uuid}`), text: texts.join("\n\n"), images });
        }
        pushUnshown();
        continue;
      }
      if (type === "assistant") {
        if (!Array.isArray(content)) throw new Error("assistant content");
        content.forEach((item, i) => {
          const b = readObject(item);
          if (!b) unshown = true;
          else if (b.type === "text") {
            out.push({ ...base, kind: "text", key: keyOf(`a-${rec.uuid}-${i}`), text: readString(b.text) ?? "" });
          } else if (b.type === "thinking" || b.type === "redacted_thinking") {
            const redacted = b.type === "redacted_thinking";
            out.push({ ...base, kind: "thinking", key: keyOf(`th-${rec.uuid}-${i}`), text: redacted ? "" : (readString(b.thinking) ?? ""), redacted });
          } else if (b.type === "tool_use") {
            const id = readString(b.id) ?? `${rec.uuid}-${i}`;
            const tool = { ...base, kind: "tool" as const, key: keyOf(`t-${id}`), toolUseId: id, name: readString(b.name), input: readObject(b.input), result: null };
            toolByUseId.set(id, tool);
            out.push(tool);
          } else unshown = true;
        });
        pushUnshown();
        continue;
      }
      out.push({ ...base, kind: "raw", key: keyOf(`raw-${rec.uuid}`), record: rec });
    } catch {
      out.push({ ...base, kind: "raw", key: keyOf(`raw-${rec.uuid}`), record: rec });
    }
  }
  return out;
}

/** Separates a sidechain block's key from a nested block's own key. */
export const NEST_SEP = "/";

/** The blocks inside a subagent sidechain, keyed `<group key>/<own key>` so a
 *  nested step is a unique, URL-safe `?step=` value at session level. */
export function nestedBlocks(group: Extract<Block, { kind: "sidechain" }>, showMeta: boolean): Block[] {
  return buildBlocks(group.records, { showMeta, nestSidechains: false }).map((b) => ({ ...b, key: `${group.key}${NEST_SEP}${b.key}` }));
}

/** The top-level block key of a (possibly nested) step key. */
export function topKeyOf(key: string): string {
  const i = key.indexOf(NEST_SEP);
  return i < 0 ? key : key.slice(0, i);
}

/** Resolves a `?step=` key, nested ones included, to its block. */
export function resolveBlock(blocks: readonly Block[], key: string | null, showMeta: boolean): Block | null {
  if (!key) return null;
  const top = blocks.find((b) => b.key === topKeyOf(key)) ?? null;
  if (!top || top.key === key) return top;
  return top.kind === "sidechain" ? (nestedBlocks(top, showMeta).find((b) => b.key === key) ?? null) : null;
}

/** First block index of each turn, for J/K and `/t/:turn` scrolling. */
export function turnStarts(blocks: readonly Block[]): Map<string, number> {
  const starts = new Map<string, number>();
  blocks.forEach((b, i) => {
    if (b.turnId && !starts.has(b.turnId)) starts.set(b.turnId, i);
  });
  return starts;
}
