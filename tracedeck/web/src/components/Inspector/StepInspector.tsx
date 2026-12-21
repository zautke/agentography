import { useMemo, useState } from "react";
import type { Block } from "../../lib/facsimile";
import type { SessionKey } from "../../lib/sessionKey";
import { readNumber, readObject } from "../../lib/raw";
import { formatClock, formatDuration } from "../../lib/time";
import { useSessionArtifacts } from "../../lib/useSessionArtifacts";
import { faxOf } from "../../stores/navStore";
import { ArtifactsTab, PayloadTab, RawTab } from "./Inspector";

type Tab = "payload" | "raw" | "artifacts";

/** Inspector for a Transcript step (W6): Payload for tool cards, Raw (the
 *  verbatim transcript record(s), with Copy), Artifacts, and the step's
 *  tokens and timing. */
export function StepInspector({
  sessionKey,
  block,
  tab: urlTab,
  onTab,
}: {
  sessionKey: SessionKey;
  block: Block | null;
  tab: string | null;
  onTab: (tab: string) => void;
}) {
  const { artifacts } = useSessionArtifacts(sessionKey);
  const [localTab, setLocalTab] = useState<Tab>("payload");

  const [record, resultRecord] = useMemo(() => {
    const records = faxOf(sessionKey).records;
    const find = (uuid: string | undefined) => (uuid ? (records.find((r) => r.uuid === uuid) ?? null) : null);
    return [find(block?.uuid), find(block?.kind === "tool" ? block.result?.uuid : undefined)];
  }, [sessionKey, block]);

  const tabs: Tab[] = [];
  if (block?.kind === "tool") tabs.push("payload");
  if (block) tabs.push("raw");
  if (artifacts.length > 0) tabs.push("artifacts");
  const requested = (urlTab as Tab | null) ?? localTab;
  const tab = tabs.includes(requested) ? requested : (tabs[0] ?? null);
  const setTab = (t: Tab) => {
    setLocalTab(t);
    onTab(t);
  };

  if (!tab) {
    return <div className="flex h-full items-center justify-center p-4 text-center text-[13px] text-[var(--color-text-tertiary)]">Select a step to inspect it.</div>;
  }

  const usage = readObject(readObject(readObject(record?.raw)?.message)?.usage);
  const tokens = usage
    ? (["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"] as const)
        .map((k) => [k.replace("_input_tokens", "").replace("_tokens", ""), readNumber(usage[k])] as const)
        .filter(([, v]) => v !== null)
    : [];
  const ms = block?.kind === "tool" && block.result?.ts && block.ts ? Date.parse(block.result.ts) - Date.parse(block.ts) : null;

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 gap-1 border-b border-[var(--color-border-primary)] px-3 pt-2">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-t-[var(--border-radius-sm)] px-2.5 py-1.5 text-[12px] font-medium uppercase tracking-[var(--letter-spacing-wide)] ${
              tab === t ? "border-b-2 border-b-[var(--color-accent-primary)] text-[var(--color-text-primary)]" : "text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      {block && (
        <div className="flex shrink-0 flex-wrap gap-x-3 gap-y-1 border-b border-[var(--color-border-secondary)] px-3 py-1.5 font-mono text-[11px] text-[var(--color-text-tertiary)]">
          <span>{block.kind}</span>
          {block.ts && <span>{formatClock(block.ts)}</span>}
          {ms !== null && Number.isFinite(ms) && <span>{formatDuration(ms)}</span>}
          {tokens.map(([k, v]) => (
            <span key={k}>
              {k} {v}
            </span>
          ))}
          <span className="w-full truncate" title={block.uuid}>
            {block.uuid}
          </span>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {tab === "payload" && block?.kind === "tool" && <PayloadTab toolInput={block.input} toolResponse={block.result?.raw ?? null} />}
        {tab === "raw" && block && <RawTab raw={block.kind === "tool" && block.result ? { call: record?.raw ?? null, result: resultRecord?.raw ?? block.result.raw } : (record?.raw ?? null)} />}
        {tab === "artifacts" && <ArtifactsTab sessionKey={sessionKey} artifacts={artifacts} />}
      </div>
    </div>
  );
}
