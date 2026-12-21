import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import { HttpError, fetchFacsimilePage, fetchProjects, fetchTurns, type FacsimileRecord, type ProjectInfo, type TurnInfo } from "../lib/api";
import type { SessionKey } from "../lib/sessionKey";

/** Projects, per-conversation turns and the paged facsimile (W3/W5). One
 *  module store; the per-session event stores (registry.ts) stay as they are. */

export interface FacsimileState {
  records: FacsimileRecord[];
  uuids: Set<string>;
  nextCursor: string | null;
  total: number | null;
  loading: boolean;
  error: string | null;
  done: boolean;
}

interface NavState {
  projects: ProjectInfo[];
  turns: Map<SessionKey, TurnInfo[]>;
  facsimile: Map<SessionKey, FacsimileState>;
}

export const navStore = createStore<NavState>(() => ({ projects: [], turns: new Map(), facsimile: new Map() }));

export function useNav<T>(selector: (s: NavState) => T): T {
  return useStore(navStore, selector);
}

const EMPTY_FAX: FacsimileState = { records: [], uuids: new Set(), nextCursor: null, total: null, loading: false, error: null, done: false };

function setFax(key: SessionKey, patch: Partial<FacsimileState>): void {
  const facsimile = new Map(navStore.getState().facsimile);
  facsimile.set(key, { ...(facsimile.get(key) ?? EMPTY_FAX), ...patch });
  navStore.setState({ facsimile });
}

export function faxOf(key: SessionKey): FacsimileState {
  return navStore.getState().facsimile.get(key) ?? EMPTY_FAX;
}

export async function loadProjects(): Promise<void> {
  try {
    navStore.setState({ projects: await fetchProjects() });
  } catch {
    /* older server without /api/projects: the tree falls back to cwd names */
  }
}

export async function loadTurns(key: SessionKey): Promise<void> {
  try {
    const list = await fetchTurns(key);
    const turns = new Map(navStore.getState().turns);
    turns.set(key, list);
    navStore.setState({ turns });
  } catch {
    /* no turn index yet: the conversation simply shows no children */
  }
}

export const TURNS_REFRESH_MS = 3000;
/** Conversations with a turn refresh queued or running; true = more arrived since. */
const turnsRefresh = new Map<SessionKey, boolean>();

/** Re-reads a growing conversation's turns, at most one request per
 *  TURNS_REFRESH_MS and never two at once, with a trailing read so the last
 *  records count. */
function refreshTurns(key: SessionKey): void {
  if (turnsRefresh.has(key)) {
    turnsRefresh.set(key, true);
    return;
  }
  turnsRefresh.set(key, false);
  setTimeout(() => {
    turnsRefresh.set(key, false);
    void loadTurns(key).then(() => {
      const more = turnsRefresh.get(key) === true;
      turnsRefresh.delete(key);
      if (more) refreshTurns(key);
    });
  }, TURNS_REFRESH_MS);
}

/** Appends records, skipping uuids already held (live SSE appends and the
 *  paged backlog can overlap). */
export function appendRecords(key: SessionKey, incoming: FacsimileRecord[]): void {
  const cur = faxOf(key);
  const fresh = incoming.filter((r) => !cur.uuids.has(r.uuid));
  if (fresh.length === 0) return;
  const uuids = new Set(cur.uuids);
  for (const r of fresh) uuids.add(r.uuid);
  setFax(key, { records: [...cur.records, ...fresh], uuids });
}

const PAGE_LIMIT = 500;

/** Live SSE appends wait here until the paged backlog is complete, so they
 *  never land ahead of older pages. */
const pendingLive = new Map<SessionKey, FacsimileRecord[]>();

export function appendLive(key: SessionKey, records: FacsimileRecord[]): void {
  refreshTurns(key);
  if (faxOf(key).done) appendRecords(key, records);
  else pendingLive.set(key, [...(pendingLive.get(key) ?? []), ...records]);
}

const loadingAll = new Set<SessionKey>();

function flushLive(key: SessionKey): void {
  const buffered = pendingLive.get(key);
  if (!buffered) return;
  pendingLive.delete(key);
  appendRecords(key, buffered);
}

/** Pages the whole conversation in, one page at a time; the buffered live
 *  appends flush the moment the last page lands. Safe to call repeatedly,
 *  and it is the retry: a new attempt clears a stored error and resumes at
 *  the cursor of the last page that loaded. */
export async function ensureFacsimile(key: SessionKey): Promise<void> {
  if (loadingAll.has(key)) return;
  loadingAll.add(key);
  try {
    if (faxOf(key).error) {
      staleRestarts.delete(key); // a manual retry gets fresh stale-cursor restarts
      setFax(key, { error: null });
    }
    while (!faxOf(key).done && !faxOf(key).error) await loadNextFacsimilePage(key);
  } finally {
    loadingAll.delete(key);
  }
  // After a failed load it stays queued for the retry.
  if (faxOf(key).done && reconcileAfterLoad.delete(key)) reconcileFacsimile(key);
}

/** Where the last loaded page began: its cursor, and how many records came
 *  before it. */
const lastPage = new Map<SessionKey, { cursor: string | null; before: number }>();
/** Sessions whose next page replaces everything from `lastPage` on. */
const rewinding = new Set<SessionKey>();
/** Sessions whose stream (re)opened while a load was running. */
const reconcileAfterLoad = new Set<SessionKey>();

/** Catches a finished conversation up after its stream (re)opens. The stream
 *  sends only live records, so whatever landed while it was closed must come
 *  from REST: re-read from the last page on. If a load is running, its final
 *  page may already have been read, so the catch-up runs right after it. */
export function reconcileFacsimile(key: SessionKey): void {
  if (loadingAll.has(key)) {
    reconcileAfterLoad.add(key);
    return;
  }
  const last = lastPage.get(key);
  if (!faxOf(key).done || !last) return;
  rewinding.add(key);
  setFax(key, { done: false, nextCursor: last.cursor });
  refreshTurns(key);
  void ensureFacsimile(key);
}

/** Loads the next page; call repeatedly until `done`. No cap: the whole
 *  conversation is kept (virtualized rendering keeps it cheap). */
export async function loadNextFacsimilePage(key: SessionKey): Promise<void> {
  const cur = faxOf(key);
  if (cur.loading || cur.done) return;
  setFax(key, { loading: true, error: null });
  try {
    const page = await fetchFacsimilePage(key, cur.nextCursor, PAGE_LIMIT);
    if (restarting.has(key)) {
      // First page after a stale-cursor restart: swap the old pages out in
      // one update, so the list never flashes empty. Step keys derive from
      // uuids, so the selected step survives the swap.
      restarting.delete(key);
      setFax(key, { records: [], uuids: new Set() });
    } else if (rewinding.has(key)) {
      const records = faxOf(key).records.slice(0, lastPage.get(key)?.before ?? 0);
      setFax(key, { records, uuids: new Set(records.map((r) => r.uuid)) });
    }
    rewinding.delete(key);
    lastPage.set(key, { cursor: cur.nextCursor, before: faxOf(key).records.length });
    appendRecords(key, page.records);
    const done = page.nextCursor === null;
    setFax(key, { loading: false, nextCursor: page.nextCursor, total: page.total, done });
    if (done) {
      staleRestarts.delete(key);
      flushLive(key); // deduped by uuid against the reloaded pages
    }
  } catch (e) {
    // 409 "stale cursor": the session's transcript source changed under the
    // cursor (raw/transcript.jsonl appears at SessionEnd). Restart paging
    // from the first page instead of showing an error.
    if (e instanceof HttpError && e.status === 409 && (staleRestarts.get(key) ?? 0) < MAX_STALE_RESTARTS) {
      staleRestarts.set(key, (staleRestarts.get(key) ?? 0) + 1);
      restarting.add(key);
      setFax(key, { loading: false, nextCursor: null, total: null, done: false });
      return;
    }
    setFax(key, { loading: false, error: e instanceof Error ? e.message : String(e) });
  }
}

/** Sessions whose next page replaces, not extends, the loaded records. */
const restarting = new Set<SessionKey>();
/** Consecutive stale-cursor restarts; past the cap a 409 is a real error
 *  (guards against a server that answers 409 forever). */
const staleRestarts = new Map<SessionKey, number>();
const MAX_STALE_RESTARTS = 3;
