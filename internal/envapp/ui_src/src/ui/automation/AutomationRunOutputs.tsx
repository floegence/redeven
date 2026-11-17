import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { Button } from "@floegence/floe-webapp-core/ui";
import { ArrowUpRight, ChevronDown, FileText, FolderOpen, RefreshCw } from "lucide-solid";
import { request, type Run } from "./api";
import { useI18n } from "../i18n";

/** The run's actual outputs directory, surfaced beside the execution graph. */
export function AutomationRunOutputs(props: {
  run: Run; ready?: boolean; active?: boolean; t: (key: string) => string;
  onPreview?: (path: string) => void; onOpenDirectory?: (path: string) => void; onFiles: () => void;
}) {
  const i18n = useI18n();
  const [entries, setEntries] = createStore<{ path: string; directory: boolean; size: number }[]>([]);
  const [open, setOpen] = createSignal(true), [error, setError] = createSignal(""), [refresh, setRefresh] = createSignal(0);
  const artifacts = createMemo(() => props.run.artifacts.filter(item => !item.invalidated));
  const runID = createMemo(() => props.run.id);
  const eligible = createMemo(() => props.active !== false && props.ready !== false && props.run.workspace_ready && props.run.definition.format === 2);
  const running = createMemo(() => !["completed", "failed", "partial", "canceled", "skipped"].includes(props.run.status));
  createEffect(on(runID, () => { setEntries([]); setError(""); setOpen(true); }));
  createEffect(() => {
    const id = runID(), ready = eligible(), live = running();
    refresh();
    if (!ready) return;
    const controller = new AbortController();
    let pending = false;
    const load = async () => {
      if (pending) return; pending = true;
      try {
        const files = await request<typeof entries>(`/runs/${id}/files`, { path: "outputs" }, controller.signal);
        if (!controller.signal.aborted) { setEntries(reconcile(files, { key: "path" })); setError(""); }
      } catch (e) { if (!controller.signal.aborted) setError(String(e)); }
      finally { pending = false; }
    };
    void load();
    const timer = live ? setInterval(() => void load(), 4000) : undefined;
    onCleanup(() => { controller.abort(); clearInterval(timer); });
  });
  return <aside class="automation-run-outputs" aria-label={props.t("runView.outputs")}>
    <header><button class="automation-output-heading" aria-expanded={open()} onClick={() => setOpen(value => !value)}><FolderOpen size={16} /><strong>{props.t("runView.outputs")}</strong><span>{props.run.definition.format === 2 ? entries.length : artifacts().length}</span><ChevronDown size={14} classList={{ "is-closed": !open() }} /></button>
      <Button variant="ghost" size="icon" aria-label={props.t("runView.openOutputs")} disabled={props.ready === false} onClick={() => props.onOpenDirectory && props.run.directory ? props.onOpenDirectory(`${props.run.directory}/outputs`) : props.onFiles()}><ArrowUpRight size={15} /></Button>
    </header>
    <div class="automation-output-content" data-open={open()} inert={!open()} aria-hidden={!open()}>
      <Show when={error()} fallback={<Show when={entries.length || artifacts().length} fallback={<p class="automation-output-empty">{props.t("runView.noOutputs")}</p>}>
        <For each={entries.slice(0, 6)}>{entry => <button class="automation-output-file" disabled={props.ready === false} onClick={() => entry.directory ? props.onOpenDirectory ? props.onOpenDirectory(`${props.run.directory}/${entry.path}`) : props.onFiles() : props.onPreview ? props.onPreview(`${props.run.directory}/${entry.path}`) : props.onFiles()}>
          <span class="automation-output-icon"><Show when={entry.directory} fallback={<FileText size={19} />}><FolderOpen size={19} /></Show></span><span><strong>{entry.path.split("/").at(-1)}</strong><small>{entry.directory ? props.t("flow.openFiles") : i18n.formatNumber(Math.max(1, Math.ceil(entry.size / 1024)), { style: "unit", unit: "kilobyte", unitDisplay: "short" })}</small></span>
        </button>}</For>
        <For each={artifacts().slice(0, 6)}>{artifact => <button class="automation-output-file" onClick={props.onFiles}><span class="automation-output-icon"><FileText size={19} /></span><span><strong>{(props.run.execution ?? props.run.definition.nodes).find(node => node.id === artifact.node_id)?.title ?? artifact.node_id}</strong><small>{artifact.media_type}</small></span></button>}</For>
        <Show when={entries.length > 6 || artifacts().length > 6}><Button variant="ghost" size="sm" onClick={props.onFiles}>{props.t("flow.moreFiles")}</Button></Show>
      </Show>}><div class="automation-output-error"><p role="alert">{error()}</p><Button variant="ghost" size="sm" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14} />{props.t("refresh")}</Button></div></Show>
    </div>
  </aside>;
}
