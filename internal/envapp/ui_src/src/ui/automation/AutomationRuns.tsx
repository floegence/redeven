import { batch, createEffect, createSignal, onCleanup } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { Button, TabPanel } from "@floegence/floe-webapp-core/ui";
import { RefreshCw, Search } from "lucide-solid";
import { request, type GlobalRunSummary } from "./api";
import { AutomationChoice } from "./AutomationChoice";
import { AutomationRunHistory } from "./AutomationRunHistory";

/** Retained owner-scoped history, independent of the currently opened workflow. */
export function AutomationRuns(props: {
  projectID?: string;
  panelId: string; tabId: string;
  active: boolean; ready: boolean; locale: string; t: (key: string) => string;
  onOpen: (id: string, signal: AbortSignal) => Promise<void>;
}) {
  const [rows, setRows] = createStore<GlobalRunSummary[]>([]);
  const [search, setSearch] = createSignal("");
  const [query, setQuery] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [cursors, setCursors] = createSignal<string[]>([""]);
  const [next, setNext] = createSignal("");
  const [loaded, setLoaded] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  const [opening, setOpening] = createSignal("");
  const [openError, setOpenError] = createSignal("");
  const [refresh, setRefresh] = createSignal(0);
  let scroller!: HTMLDivElement;
  let returnFocus = "";
  let disposed = false;
  let openingController: AbortController | undefined;
  createEffect(() => { if (!props.active || !props.ready) openingController?.abort(); });
  onCleanup(() => { disposed = true; openingController?.abort(); });
  function reset() {
    setCursors([""]); setNext(""); setLoaded(false); setError(""); setOpenError("");
    if (scroller) scroller.scrollTop = 0;
  }
  createEffect(() => {
    const value = search().trim();
    const timer = setTimeout(() => { if (value !== query()) batch(() => { reset(); setQuery(value); }); }, 200);
    onCleanup(() => clearTimeout(timer));
  });
  createEffect(() => {
    const active = props.active, ready = props.ready;
    const cursor = cursors().at(-1) ?? "", filter = status(), text = query(); void refresh();
    if (!active || !ready) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (cursor) params.set("before", cursor);
    if (filter) params.set("status", filter);
    if (text) params.set("search", text);
    let pending = false;
    const load = async () => {
      if (pending || document.hidden) return;
      pending = true; setLoading(true);
      try {
        const page = await request<{ items: GlobalRunSummary[]; next_cursor?: string }>(`/runs${params.size ? `?${params}` : ""}`, undefined, controller.signal, props.projectID);
        if (controller.signal.aborted) return;
        batch(() => { setRows(reconcile(page.items, { key: "id" })); setNext(page.next_cursor ?? ""); setLoaded(true); setError(""); });
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : props.t("loadError"));
      } finally {
        pending = false; if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 5000);
    onCleanup(() => { controller.abort(); clearInterval(timer); });
  });
  createEffect(() => {
    if (props.active && returnFocus) {
      const id = returnFocus; returnFocus = "";
      const frame = requestAnimationFrame(() => scroller.querySelector<HTMLButtonElement>(`[data-run-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }));
      onCleanup(() => cancelAnimationFrame(frame));
    }
  });
  async function open(id: string) {
    if (opening() || !props.ready) return;
    setOpening(id); setOpenError(""); returnFocus = id;
    const controller = new AbortController(); openingController = controller;
    try { await props.onOpen(id, controller.signal); }
    catch (error) { if (!disposed && !controller.signal.aborted) setOpenError(error instanceof Error ? error.message : props.t("loadError")); }
    finally { if (!disposed) setOpening(""); }
  }
  function turn(direction: -1 | 1) {
    if (loading() || !props.ready) return;
    if (direction === 1 && next()) setCursors(value => [...value, next()]);
    else if (direction === -1 && cursors().length > 1) setCursors(value => value.slice(0, -1));
    else return;
    setLoaded(false); setNext(""); scroller.scrollTop = 0;
  }
  return <TabPanel class="automation-global-runs" id={props.panelId} labelledBy={props.tabId} keepMounted
    active={props.active} hidden={!props.active} inert={!props.active}>
    <div class="automation-runs-controls">
      <label class="automation-search" data-floe-input-surface><Search size={15} aria-hidden="true" /><input type="search" value={search()} aria-label={props.t("history.search")} placeholder={props.t("history.search")} onInput={event => setSearch(event.currentTarget.value)} /></label>
      <AutomationChoice label={props.t("history.status")} value={status()} items={[{ id: "", label: props.t("history.allStatuses") }, { id: "active", label: props.t("history.active") }, ...["completed", "failed", "partial", "review", "blocked", "queued", "canceled", "skipped"].map(id => ({ id, label: props.t(`states.${id}`) }))]}
        onChange={value => batch(() => { reset(); setStatus(value); })} />
      <Button variant="ghost" size="icon" aria-label={props.t("refresh")} disabled={!props.ready || loading()} onClick={() => setRefresh(value => value + 1)}><RefreshCw size={15} /></Button>
    </div>
    <div class="automation-global-runs-scroll" ref={scroller}>
      <AutomationRunHistory global runs={rows} locale={props.locale} t={props.t} ready={props.ready} loaded={loaded()} loading={loading()} error={openError() || error()} opening={opening()}
        page={cursors().length - 1} hasNext={!!next()} canRun={false} filtered={!!query() || !!status()} onOpen={id => void open(id)} onPage={turn} onRun={() => {}}
        onRefresh={() => { setOpenError(""); setRefresh(value => value + 1); }} />
    </div>
  </TabPanel>;
}
