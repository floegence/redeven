import { For, Show, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { Button } from "@floegence/floe-webapp-core/ui";
import { FileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import { ArrowUpRight, ChevronDown, FolderOpen, RefreshCw } from "lucide-solid";
import { request, type Run } from "./api";
import { useI18n } from "../i18n";
import { canvasCopy } from './automationCanvasMessages';
import { extNoDot } from '../widgets/FileBrowserShared';

const previewLimit = 6;
const basename = (path: string) => path.split('/').at(-1) || path;

function OutputRow(props: { name: string; fileName?: string; directory?: boolean; detail: string; meta?: string; disabled?: boolean; onOpen: () => void }) {
  return <button type="button" class="automation-output-file" title={props.detail} aria-description={props.detail} disabled={props.disabled} onClick={props.onOpen}>
    <span class="automation-output-icon" aria-hidden="true"><FileItemIcon item={{ name: props.fileName ?? '', type: props.directory ? 'folder' : 'file' }} size={16} /></span>
    <span class="automation-output-name">{props.name}</span>
    <Show when={props.meta}><small>{props.meta}</small></Show>
  </button>;
}

/** The run's actual outputs directory, surfaced beside the execution graph. */
export function AutomationRunOutputs(props: {
  projectID?: string;
  run: Run; ready?: boolean; active?: boolean; t: (key: string) => string;
  onPreview?: (path: string) => void; onOpenDirectory?: (path: string) => void; onFiles: () => void;
}) {
  const i18n = useI18n();
  const [entries, setEntries] = createStore<{ path: string; directory: boolean; size: number }[]>([]);
  const [presented, setPresented] = createStore<{path:string;title:string;node_id:string;status:string}[]>([]);
  const remaining = createMemo(() => entries.filter(f => !presented.some(p => p.path === f.path)));
  const [open, setOpen] = createSignal(true), [error, setError] = createSignal(""), [refresh, setRefresh] = createSignal(0);
  const artifacts = createMemo(() => props.run.artifacts.filter(item => !item.invalidated));
  const count = () => presented.length + remaining().length + artifacts().length;
  const contentID = createUniqueId();
  const nodeTitle = (id: string) => (props.run.execution ?? props.run.definition.nodes).find(node => node.id === id)?.title || id;
  const openDirectory = () => props.onOpenDirectory && props.run.directory ? props.onOpenDirectory('outputs') : props.onFiles();
  const previewFile = (path: string) => props.onPreview ? props.onPreview(path) : props.onFiles();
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
        const [files, deliveries] = await Promise.allSettled([request<typeof entries>(`/runs/${id}/files`, { path: 'outputs' }, controller.signal, props.projectID), request<typeof presented>(`/runs/${id}/presentations`, undefined, controller.signal, props.projectID)]);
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
  return <aside class="automation-run-outputs" data-open={open()} aria-label={props.t("runView.outputs")}>
    <header><button type="button" class="automation-output-heading" aria-controls={contentID} aria-expanded={open()} onClick={() => setOpen(value => !value)}><FolderOpen size={15} /><strong>{props.t("runView.outputs")}</strong><span>{i18n.formatNumber(count())}</span><ChevronDown size={13} classList={{ "is-closed": !open() }} /></button>
      <button type="button" class="automation-output-directory" title={props.t("runView.openOutputs")} aria-label={props.t("runView.openOutputs")} disabled={props.ready === false} onClick={openDirectory}><ArrowUpRight size={15} /></button>
    </header>
    <div id={contentID} class="automation-output-content" hidden={!open()} inert={!open()}>
      <Show when={count()} fallback={<Show when={!error()}><p class="automation-output-empty">{props.t("runView.noOutputs")}</p></Show>}>
        <For each={presented.slice(0, previewLimit)}>{entry => <OutputRow name={entry.title || basename(entry.path)}
          fileName={basename(entry.path)} meta={extNoDot(basename(entry.path))?.toUpperCase()}
          detail={[entry.title, entry.path, `${canvasCopy[i18n.locale()].presented} · ${nodeTitle(entry.node_id)}`].filter(Boolean).join('\n')}
          disabled={props.ready === false || !['available','changed'].includes(entry.status)} onOpen={() => previewFile(entry.path)} />}</For>
        <For each={remaining().slice(0, Math.max(0, previewLimit - presented.length))}>{entry => <OutputRow name={basename(entry.path)} detail={entry.path}
          fileName={basename(entry.path)} directory={entry.directory} meta={entry.directory ? undefined : i18n.formatNumber(Math.ceil(entry.size / 1024), { style: 'unit', unit: 'kilobyte', unitDisplay: 'short' })}
          disabled={props.ready === false} onOpen={() => entry.directory ? (props.onOpenDirectory ? props.onOpenDirectory(entry.path) : props.onFiles()) : previewFile(entry.path)} />}</For>
        <For each={artifacts().slice(0, Math.max(0, previewLimit - presented.length - remaining().length))}>{artifact => <OutputRow name={nodeTitle(artifact.node_id)} detail={artifact.media_type} meta={artifact.media_type} onOpen={props.onFiles} />}</For>
        <Show when={count() > previewLimit}><Button variant="ghost" size="sm" disabled={props.ready === false} onClick={props.run.definition.format === 2 ? openDirectory : props.onFiles}>{props.t("flow.moreFiles")}</Button></Show>
      </Show><Show when={error()}><div class="automation-output-error"><p role="alert">{error()}</p><Button variant="ghost" size="sm" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14} />{props.t("refresh")}</Button></div></Show>
    </div>
  </aside>;
}
