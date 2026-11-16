import { For, Show, createEffect, createMemo, createSignal, on, type Accessor, type JSX } from 'solid-js';
import { KeepAliveStack } from '@floegence/floe-webapp-core/layout';
import { DataTable, Dropdown, SurfaceFloatingLayer, Tag, type DropdownItem } from '@floegence/floe-webapp-core/ui';
import { ArchiveIcon, ArrowRight, MoreHorizontal, Pin, Tag as TagIcon, Trash } from '@floegence/floe-webapp-core/icons';
import type { GraphLayoutEngine } from '@floegence/floe-webapp-core/graph';
import { TessivenIcon } from './TessivenIcon';
import { TessivenLibraryCard } from './TessivenLibraryCard';
import type { Canvas, TessivenText, TessivenTransport } from './types';

export type LibraryAction = 'open' | 'pin' | 'tags' | 'archive' | 'delete';
export function TessivenLibrary(props: {
  canvases: Canvas[]; view: string; t: TessivenText; locale?: string;
  transport: TessivenTransport; layoutEngine: GraphLayoutEngine;
  canWrite: boolean; busy: boolean; visible: boolean;
  onAction: (action: LibraryAction, canvas: Canvas) => void | Promise<void>;
}) {
  let root!: HTMLDivElement;
  const [context, setContext] = createSignal<{ id: string; owner: HTMLElement; x: number; y: number }>();
  const current = () => props.canvases.find(canvas => canvas.id === context()?.id);
  const pinned = createMemo(() => props.canvases.filter(canvas => canvas.organization?.pinned));
  const regular = createMemo(() => props.canvases.filter(canvas => !canvas.organization?.pinned));
  createEffect(() => { if (!props.visible || !current()) setContext(undefined); });
  createEffect(on(() => props.view, () => setContext(undefined), { defer: true }));
  const items = (canvas: Canvas): DropdownItem[] => {
    const disabled = !props.canWrite || props.busy || canvas.deleting;
    return [
      { id: 'open', label: props.t('openCanvas'), icon: () => <ArrowRight /> },
      { id: 'pin', label: props.t(canvas.organization?.pinned ? 'unpin' : 'pin'), icon: () => <Pin />, disabled },
      { id: 'tags', label: props.t('editTags'), icon: () => <TagIcon />, disabled },
      { id: 'lifecycle-separator', label: '', separator: true },
      { id: 'archive', label: props.t(canvas.archived ? 'unarchive' : 'archive'), icon: () => <ArchiveIcon />, disabled },
      { id: 'delete', label: props.t(canvas.deleting ? 'retryDelete' : 'deleteCanvas'), icon: () => <Trash />, tone: 'danger', disabled: !props.canWrite || props.busy },
    ];
  };
  const actions = (canvas: Canvas) => <Dropdown align="end" triggerClass="tessiven-icon-button" trigger={<MoreHorizontal />}
    triggerAriaLabel={props.t('canvasActionsFor', { title: canvas.title })} items={items(canvas)}
    onSelect={id => props.onAction(id as LibraryAction, canvas)} />;
  const unpin = (canvas: Canvas) => <Show when={canvas.organization?.pinned}>
    <button type="button" class="tessiven-pin-button" aria-label={props.t('unpin')} title={props.t('unpin')}
      disabled={!props.canWrite || props.busy || canvas.deleting} onClick={async event => {
        const trigger = event.currentTarget;
        const focused = document.activeElement === trigger;
        await props.onAction('pin', canvas);
        // Restore keyboard position after the item moves, without stealing a later focus.
        if (!focused || trigger.isConnected || document.activeElement !== document.body) return;
        const owner = [...root.querySelectorAll<HTMLElement>('[data-tessiven-canvas]')].find(item => item.dataset.tessivenCanvas === canvas.id && item.getClientRects().length);
        const target = owner?.matches('button') ? owner : owner?.querySelector('button');
        target?.focus({ preventScroll: true });
      }}><Pin aria-hidden="true" /></button>
  </Show>;
  const scopes = (render: (rows: Accessor<Canvas[]>, isPinned: boolean) => JSX.Element) => <For each={[true, false]}>{isPinned => {
    const rows = isPinned ? pinned : regular;
    return <Show when={rows().length}>
      <section class="tessiven-library-scope" data-tessiven-library-scope={isPinned ? 'pinned' : 'regular'} aria-label={props.t(isPinned ? 'pinned' : 'library')}>
        <Show when={pinned().length}><h2 class="tessiven-library-scope-title"><Show when={isPinned}><Pin aria-hidden="true" /></Show>{props.t(isPinned ? 'pinned' : 'library')}</h2></Show>
        {render(rows, isPinned)}
      </section>
    </Show>;
  }}</For>;
  function showContext(event: MouseEvent | KeyboardEvent) {
    if (event instanceof KeyboardEvent && event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    const target = event.target instanceof Element ? event.target : undefined;
    const entry = target?.closest<HTMLElement>('[data-tessiven-canvas]') ?? target?.closest('tr')?.querySelector<HTMLElement>('[data-tessiven-canvas]');
    const canvas = props.canvases.find(item => item.id === entry?.dataset.tessivenCanvas);
    if (!entry || !canvas) return;
    event.preventDefault(); event.stopPropagation();
    const owner = entry.matches('button') ? entry : entry.querySelector<HTMLButtonElement>('button')!;
    const rect = owner.getBoundingClientRect();
    setContext({ id: canvas.id, owner, x: event instanceof MouseEvent ? event.clientX : rect.left + 16, y: event instanceof MouseEvent ? event.clientY : rect.bottom });
  }
  const tags = (canvas: Canvas) => <div class="tessiven-library-tags"><For each={canvas.organization?.tags.slice(0, 3)}>{tag => <Tag size="sm" class="tessiven-library-tag" title={tag}>{tag}</Tag>}</For>
    <Show when={(canvas.organization?.tags.length ?? 0) > 3}><span class="tessiven-tag-overflow" title={canvas.organization?.tags.slice(3).join(', ')}>+{canvas.organization!.tags.length - 3}</span></Show>
  </div>;
  return <div ref={root} onContextMenu={showContext} onKeyDown={showContext}>
    <KeepAliveStack class="tessiven-library-content" activeId={props.view === 'table' ? 'table' : 'cards'} views={[
      { id: 'cards', class: 'tessiven-library-view', render: () => scopes(rows => <div class="tessiven-library-grid"><For each={rows()}>{canvas =>
      <TessivenLibraryCard canvas={canvas} transport={props.transport} t={props.t} locale={props.locale} layoutEngine={props.layoutEngine}
        onOpen={() => props.onAction('open', canvas)} actions={actions(canvas)} pinAction={unpin(canvas)} />
    }</For></div>) },
      { id: 'table', class: 'tessiven-library-view', render: () => scopes((rows, isPinned) =>
      <DataTable rows={rows()} rowKey={canvas => canvas.id} ariaLabel={props.t(isPinned ? 'pinned' : 'libraryTitle')} class="tessiven-library-table" columns={[
        { id: 'title', header: props.t('canvasTitle'), class: 'tessiven-table-title-cell', cell: canvas => <div class="tessiven-table-title-wrap"><button class="tessiven-table-title" data-tessiven-canvas={canvas.id} onClick={() => props.onAction('open', canvas)} aria-label={canvas.title}>
          <span class="tessiven-table-mark" aria-hidden="true"><TessivenIcon kind="tessiven" /></span>
          <span class="tessiven-table-name"><strong title={canvas.title}>{canvas.title}</strong>
            <Show when={canvas.description}><span class="tessiven-table-description">{canvas.description}</span></Show>
          </span>
        </button>{unpin(canvas)}</div> },
        { id: 'tags', header: props.t('tags'), cell: tags },
        { id: 'version', header: props.t('versionColumn'), cell: canvas => <span class="tessiven-table-version" aria-label={props.t('version', { version: canvas.latest_version })}>v{canvas.latest_version}</span> },
        { id: 'updated', header: props.t('updatedColumn'), cell: canvas => <time dateTime={new Date(canvas.updated_at).toISOString()}>{new Date(canvas.updated_at).toLocaleDateString(props.locale, { month: 'short', day: 'numeric' })}</time> },
        { id: 'actions', header: props.t('canvasMenu'), cell: actions, class: 'tessiven-table-actions' },
      ]} />) },
    ]} />
    <Show when={context()} keyed>{origin => <SurfaceFloatingLayer owner={origin.owner} position={origin} estimatedSize={{ width: 1, height: 1 }} class="tessiven-library-context-anchor">
      <Dropdown open trigger={<span />} triggerClass="tessiven-context-trigger" triggerAriaLabel={props.t('canvasMenu')}
        items={() => current() ? items(current()!) : []}
        onOpenChange={open => { if (!open) { setContext(undefined); if (origin.owner.isConnected) origin.owner.focus({ preventScroll: true }); } }}
        onSelect={id => { const canvas = props.canvases.find(item => item.id === origin.id); setContext(undefined); if (canvas) props.onAction(id as LibraryAction, canvas); }} />
    </SurfaceFloatingLayer>}</Show>
  </div>;
}
