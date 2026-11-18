import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { Button } from "@floegence/floe-webapp-core/ui";
import { ArrowUpRight, ChevronDown, FileText, FolderOpen, RefreshCw } from "lucide-solid";
import { request, type Run } from "./api";
import { useI18n } from "../i18n";
import { canvasCopy } from './automationCanvasMessages';
import { FlowerIcon } from '../icons/FlowerIcon';

/** The run's actual outputs directory, surfaced beside the execution graph. */
export function AutomationRunOutputs(props: {
  run: Run; ready?: boolean; active?: boolean; t: (key: string) => string;
  onPreview?: (path: string) => void; onOpenDirectory?: (path: string) => void; onFiles: () => void;
}) {
  const i18n = useI18n();
  const [entries, setEntries] = createStore<{ path: string; directory: boolean; size: number }[]>([]);
  const [presented, setPresented] = createStore<{path:string;title:string;node_id:string;status:string}[]>([]);
  const remaining = createMemo(() => entries.filter(f => !presented.some(p => p.path === f.path)));
  const [open, setOpen] = createSignal(true), [error, setError] = createSignal(""), [refresh, setRefresh] = createSignal(0);
  const artifacts = createMemo(() => props.run.artifacts.filter(item => !item.invalidated));
  const runID = createMemo(() => props.run.id);
  const eligible = createMemo(() => props.active !== false && props.ready !== false && props.run.workspace_ready && props.run.definition.format === 2);
  const running = createMemo(() => !["completed", "failed", "partial", "canceled", "skipped"].includes(props.run.status));
  createEffect(on(runID, () => { setEntries([]); setPresented([]); setError(""); setOpen(true); }));
  createEffect(() => {
    const id = runID(), ready = eligible(), live = running();
    refresh();
    if (!ready) return;
    const controller = new AbortController();
    let pending = false;
    const load = async () => {
      if (pending) return; pending = true;
      try {
        const [files, deliveries] = await Promise.allSettled([request<typeof entries>(`/runs/${id}/files`, { path: 'outputs' }, controller.signal), request<typeof presented>(`/runs/${id}/presentations`, undefined, controller.signal)]);
        if (controller.signal.aborted) return;
        if (files.status === 'fulfilled') setEntries(reconcile(files.value, {key:'path'}));
        if (deliveries.status === 'fulfilled') setPresented(reconcile(deliveries.value, {key:'path'}));
        setError([files,deliveries].flatMap(result => result.status === 'rejected' ? [String(result.reason)] : []).join(' · '));
      } catch (e) { if (!controller.signal.aborted) setError(String(e)); }
      finally { pending = false; }
    };
    void load();
    const timer = live ? setInterval(() => void load(), 4000) : undefined;
    onCleanup(() => { controller.abort(); clearInterval(timer); });
  });
  return <aside class="automation-run-outputs" aria-label={props.t("runView.outputs")}>
    <header><button class="automation-output-heading" aria-expanded={open()} onClick={() => setOpen(value => !value)}><FolderOpen size={16} /><strong>{props.t("runView.outputs")}</strong><span>{props.run.definition.format === 2 ? remaining().length + presented.length : artifacts().length}</span><ChevronDown size={14} classList={{ "is-closed": !open() }} /></button>
      <Button variant="ghost" size="icon" aria-label={props.t("runView.openOutputs")} disabled={props.ready === false} onClick={() => props.onOpenDirectory && props.run.directory ? props.onOpenDirectory("outputs") : props.onFiles()}><ArrowUpRight size={15} /></Button>
    </header>
    <div class="automation-output-content" data-open={open()} inert={!open()} aria-hidden={!open()}>
      <Show when={presented.length || entries.length || artifacts().length} fallback={<Show when={!error()}><p class="automation-output-empty">{props.t("runView.noOutputs")}</p></Show>}>
        <Show when={presented.length}><h3 class="automation-presented-label"><FlowerIcon size={14}/>{canvasCopy[i18n.locale()].presented}</h3></Show>
        <For each={presented}>{entry => <button type="button" class="automation-output-file" title={entry.path} disabled={props.ready === false || !['available','changed'].includes(entry.status)} onClick={() => props.onPreview ? props.onPreview(entry.path) : props.onFiles()}><span class="automation-output-icon"><FileText size={19}/></span><span><strong>{entry.title || entry.path.split('/').at(-1)}</strong><small>{(props.run.execution ?? props.run.definition.nodes).find(n => n.id === entry.node_id)?.title || entry.node_id} · {entry.path.split('/').at(-1)}</small></span></button>}</For>
        <For each={remaining().slice(0, 6)}>{entry => <button class="automation-output-file" disabled={props.ready === false} onClick={() => entry.directory ? props.onOpenDirectory ? props.onOpenDirectory(entry.path) : props.onFiles() : props.onPreview ? props.onPreview(entry.path) : props.onFiles()}>
          <span class="automation-output-icon"><Show when={entry.directory} fallback={<FileText size={19} />}><FolderOpen size={19} /></Show></span><span><strong>{entry.path.split("/").at(-1)}</strong><small>{entry.directory ? props.t("flow.openFiles") : i18n.formatNumber(Math.max(1, Math.ceil(entry.size / 1024)), { style: "unit", unit: "kilobyte", unitDisplay: "short" })}</small></span>
        </button>}</For>
        <For each={artifacts().slice(0, 6)}>{artifact => <button class="automation-output-file" onClick={props.onFiles}><span class="automation-output-icon"><FileText size={19} /></span><span><strong>{(props.run.execution ?? props.run.definition.nodes).find(node => node.id === artifact.node_id)?.title ?? artifact.node_id}</strong><small>{artifact.media_type}</small></span></button>}</For>
        <Show when={entries.length > 6 || artifacts().length > 6}><Button variant="ghost" size="sm" onClick={props.onFiles}>{props.t("flow.moreFiles")}</Button></Show>
      </Show><Show when={error()}><div class="automation-output-error"><p role="alert">{error()}</p><Button variant="ghost" size="sm" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14} />{props.t("refresh")}</Button></div></Show>
    </div>
  </aside>;
}
