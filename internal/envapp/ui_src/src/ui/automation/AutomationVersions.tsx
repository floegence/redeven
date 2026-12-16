import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import { Button, FloatingWindow } from '@floegence/floe-webapp-core/ui';
import { History, ArrowDownLeft, GitCompareArrows, Layers, ChevronDown } from 'lucide-solid';
import { request, type Definition, type Workflow } from './api';
import type { RedevenLocale } from '../i18n';
import { AutomationCanvas } from './AutomationCanvas';
import { editorCanvasGraph } from './canvasLayout';
import { AutomationChangeList } from './AutomationChangeList';
import type { DefinitionChange } from './definitionEdits';
import { automationVersionMessages } from './automationVersionMessages';
import './automation-versions.css';
export type PublishedVersion = { workflow_id: string; version: number; definition: Definition; published_at: string };
type VersionSummary = Omit<PublishedVersion, 'workflow_id' | 'definition'> & { title: string };
type VersionPage = { items: VersionSummary[]; next_before?: number };
const noop = () => {};
export function AutomationVersions(props: {
  projectID?: string;
  open: boolean; ready: boolean; workflow: Workflow; draft: Definition; boundary?: HTMLElement; locale: RedevenLocale;
  t: (key: string) => string; storageKey: string; busy: boolean; dirty: boolean; canRestore: boolean;
  canPrepare?: boolean; prepareLabel?: string; onPrepare?: () => void;
  onClose: () => void; onRestore: (version: PublishedVersion) => Promise<void>;
}) {
  const workflowID = createMemo(() => props.workflow.id);
  const publishedVersion = createMemo(() => props.workflow.published_version);
  const copy = () => automationVersionMessages[props.locale];
  const [items, setItems] = createSignal<VersionSummary[]>([]);
  const [next, setNext] = createSignal<number>();
  const [selected, setSelected] = createSignal(0);
  const [publication, setPublication] = createSignal<PublishedVersion>();
  const [view, setView] = createSignal<'canvas' | 'changes'>('canvas');
  const [nodeID, setNodeID] = createSignal('');
  const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set());
  const [listLoading, setListLoading] = createSignal(false);
  const [detailLoading, setDetailLoading] = createSignal(false);
  const [diffLoading, setDiffLoading] = createSignal(false);
  const loading = () => detailLoading() || diffLoading();
  const [listError, setListError] = createSignal('');
  const [error, setError] = createSignal('');
  const [changes, setChanges] = createSignal<DefinitionChange[]>([]);
  const [retry, setRetry] = createSignal(0);
  let listSequence = 0;
  let disposed = false;
  onCleanup(() => { disposed = true; listSequence++; });
  const date = (value: string) => new Intl.DateTimeFormat(props.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  async function load(append = false) {
    if (!props.ready) return;
    const id = workflowID(), sequence = ++listSequence;
    setListLoading(true); setListError('');
    try {
      const result = await request<VersionPage>(`/workflows/${id}/versions${append && next() ? `?before=${next()}` : ''}`, undefined, undefined, props.projectID);
      if (disposed || sequence !== listSequence || workflowID() !== id) return;
      setItems(previous => append ? [...previous, ...result.items] : result.items);
      setNext(result.next_before);
      if (!selected() && result.items.length) setSelected(result.items[0].version);
    } catch (e) { if (!disposed && sequence === listSequence) setListError((e as Error).message); }
    finally { if (!disposed && sequence === listSequence) setListLoading(false); }
  }
  createEffect(on(() => workflowID(), () => {
    listSequence++; setItems([]); setNext(undefined); setSelected(0); setPublication(undefined); setChanges([]); setView('canvas');
  }));
  createEffect(() => { publishedVersion(); if (props.open && props.ready) void load(); else listSequence++; });
  createEffect(() => {
    const id = workflowID(), version = selected(); retry();
    if (!props.open || !props.ready || !version) return;
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    setDetailLoading(true); setError(''); setNodeID(''); setExpanded(new Set<string>());
    void request<PublishedVersion>(`/workflows/${id}/versions/${version}`, undefined, controller.signal, props.projectID).then(value => {
      if (!controller.signal.aborted) setPublication(value);
    }).catch(e => { if (!controller.signal.aborted) setError((e as Error).message); })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
  });
  createEffect(() => {
    const published = publication(), current = props.draft; retry();
    if (!props.open || !props.ready || view() !== 'changes' || !published || published.version !== selected()) return;
    const controller = new AbortController(); onCleanup(() => { controller.abort(); setDiffLoading(false); });
    setDiffLoading(true); setError('');
    void request<DefinitionChange[]>(`/workflows/${workflowID()}/diff`, { before: published.definition, after: current }, controller.signal, props.projectID)
      .then(value => { if (!controller.signal.aborted) setChanges(value); })
      .catch(e => { if (!controller.signal.aborted) setError((e as Error).message); })
      .finally(() => { if (!controller.signal.aborted) setDiffLoading(false); });
  });
  const graph = createMemo(() => editorCanvasGraph(publication()?.definition.nodes ?? []));
  const selectedNode = createMemo(() => {
    const path = graph().paths.get(nodeID());
    let nodes = publication()?.definition.nodes ?? [];
    for (const [index, id] of (path ?? []).entries()) { const node = nodes.find(n => n.id === id); if (index === path!.length - 1) return node; nodes = node?.steps ?? []; }
  });
  const restorable = () => publication()?.definition.format === 2 && !props.workflow.plugin;
  return <FloatingWindow open={props.open} onOpenChange={open => { if (!open) props.onClose(); }} boundary={props.boundary}
    title={copy().history} titleIcon={<History size={16}/>} defaultSize={{ width: 960, height: 660 }}
    defaultPosition={{ x: Math.max(12, ((props.boundary?.clientWidth ?? 1200) - 960) / 2), y: 20 }} minSize={{ width: 320, height: 360 }} compactBelow={640}
    viewportInsets={{ top: 12, bottom: 12, left: 12, right: 12 }} maximizable={false} labels={{ close: props.t('close'), maximize: props.t('expand'), restore: props.t('restore') }}
    class="automation-versions-window" zIndex={40}
    footer={<Show when={publication()}><div class="automation-version-footer"><p>{props.dirty ? copy().saveFirst : restorable() ? copy().restoreHelp : copy().readOnly}</p>
      <Show when={props.canPrepare && restorable()} fallback={<Button size="sm" disabled={props.busy || !props.ready || props.dirty || !props.canRestore || !restorable() || loading() || !!error() || publication()?.version !== selected()} onClick={() => void props.onRestore(publication()!)}><ArrowDownLeft size={14}/>{copy().restore}</Button>}><Button size="sm" disabled={props.busy || !props.ready} onClick={props.onPrepare}>{props.prepareLabel}</Button></Show>
    </div></Show>}>
    <section class="automation-versions" aria-label={copy().history}>
      <nav class="automation-version-list" aria-label={copy().history} aria-busy={listLoading()}>
        <For each={items()}>{item => <button type="button" class="automation-version-item" aria-current={selected() === item.version ? 'true' : undefined} onClick={() => setSelected(item.version)}>
          <span><strong>v{item.version}</strong><Show when={item.version === props.workflow.published_version}><span class="automation-version-latest-dot" aria-label={copy().latest}/></Show></span>
          <time dateTime={item.published_at}>{date(item.published_at)}</time>
        </button>}</For>
        <Show when={listLoading()}><p role="status">{copy().loading}</p></Show>
        <Show when={listError()}><div role="alert"><p>{listError()}</p><Button variant="ghost" size="sm" onClick={() => void load(items().length > 0)}>{copy().retry}</Button></div></Show>
        <Show when={next()}><Button variant="ghost" size="sm" disabled={listLoading()} onClick={() => void load(true)}><ChevronDown size={14}/>{copy().more}</Button></Show>
      </nav>
      <div class="automation-version-content" aria-busy={loading()}>
        <Show when={publication()} fallback={<div class="automation-version-empty" hidden={!!listError()}><History size={26}/><h3>{listLoading() || selected() ? copy().loading : copy().empty}</h3><Show when={!listLoading() && !listError() && !selected()}><p>{copy().emptyHelp}</p></Show></div>}>{published => <>
          <header class="automation-version-heading"><div><strong>v{published().version}</strong><Show when={published().version === props.workflow.published_version}><span>{copy().latest}</span></Show></div><h3>{published().definition.title}</h3><time dateTime={published().published_at}>{date(published().published_at)}</time></header>
          <nav class="automation-version-tabs" aria-label={copy().details}><Button variant="ghost" size="sm" aria-pressed={view() === 'canvas'} onClick={() => setView('canvas')}><Layers size={14}/>{props.t('canvas')}</Button><Button variant="ghost" size="sm" aria-pressed={view() === 'changes'} onClick={() => setView('changes')}><GitCompareArrows size={14}/>{copy().compare}</Button></nav>
          <Show when={view() === 'canvas'} fallback={<div class="automation-version-diff" tabindex="0" role="region" aria-label={copy().compare}><p class="automation-version-comparison">v{published().version} → {copy().draft}</p><AutomationChangeList changes={changes()} definition={props.draft} locale={props.locale} t={props.t}/></div>}>
            <div class="automation-version-canvas">
              <AutomationCanvas inspect initialMinScale={0.3} active={props.open && view() === 'canvas'} legacy={published().definition.format !== 2} nodes={graph().nodes} selected={nodeID()} storageKey={`${props.storageKey}:version:${workflowID()}:${published().version}`} canEdit={false} t={props.t} status={() => ''}
                onSelect={setNodeID} onEdit={setNodeID} onAdd={noop} onDuplicate={noop} onRemove={noop} onConnect={noop} onUndo={noop} onRedo={noop} onControl={noop} onLayoutChange={noop} onFlower={noop} flowerDisabled
                expanded={expanded()} onOpenBlock={id => setExpanded(previous => { const next = new Set(previous); if (!next.delete(id)) next.add(id); return next; })}/>
            </div>
            <div class="automation-version-detail"><Show when={selectedNode()} fallback={<p>{published().definition.goal}</p>}>{node => <><h4>{node().title}</h4><p>{node().instruction}</p><For each={node().references}>{reference => <p><strong>{reference.label}</strong> · {reference.value}</p>}</For></>}</Show>
              <details><summary>{copy().details}</summary><pre>{JSON.stringify(selectedNode() ?? published().definition, null, 2)}</pre></details>
            </div>
          </Show>
        </>}</Show>
        <Show when={loading() || error()}><div class="automation-version-feedback" role={error() ? 'alert' : 'status'}><p>{error() || copy().loading}</p><Show when={error()}><Button variant="outline" size="sm" onClick={() => setRetry(value => value + 1)}>{copy().retry}</Button></Show></div></Show>
      </div>
    </section>
  </FloatingWindow>;
}
