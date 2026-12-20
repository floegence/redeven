import { Show, createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import { Button, Dropdown } from '@floegence/floe-webapp-core/ui';
import { ArrowDown, ArrowUp, MoreHorizontal, Pencil, Refresh, Trash } from '@floegence/floe-webapp-core/icons';
import { type SplitWorkspaceArrangement, type SplitWorkspaceLayout } from '@floegence/floe-webapp-core/layout';
import type { TerminalViewCatalog } from '../services/terminalViewCatalog';
import { terminalViewLimit } from '../services/terminalViewLayout';
import { useI18n } from '../i18n';
import { TerminalLayoutPicker, TerminalNewViewPicker } from './TerminalLayoutPicker';
import { Dialog } from '../primitives/EnvAppModal';
import { FloatingContextMenu } from './FloatingContextMenu';
import { TerminalSidebarRows } from './TerminalSidebarRows';
import { readUIStorageJSON, writeUIStorageJSON } from '../services/uiStorage';

export function TerminalViewList(props: {
  catalog: TerminalViewCatalog;
  localViews?: ReturnType<TerminalViewCatalog['views']>;
  orderStorageKey: string;
  activeId: string | null;
  query: string;
  disabled: boolean;
  onSelect: (id: string) => void;
  onNew: (template: SplitWorkspaceLayout) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  arrangements: (id: string) => readonly SplitWorkspaceArrangement[];
  onArrange: (arrangementId: string, viewId: string) => void;
  contextMenuId: string;
  menuRef: (element: HTMLDivElement | null) => void;
  onEditingChange: (editing: boolean) => void;
}) {
  const i18n = useI18n();
  const [editing, setEditing] = createSignal<string | null>(null);
  const [name, setName] = createSignal('');
  const [context, setContext] = createSignal<{ id: string; x: number; y: number; anchor: HTMLElement } | null>(null);
  createEffect(() => props.onEditingChange(editing() !== null));
  onCleanup(() => props.onEditingChange(false));
  let selectNameOnFocus = false;
  const [order, setOrder] = createSignal<string[]>([]);
  const [dragged, setDragged] = createSignal<string | null>(null);
  const [target, setTarget] = createSignal<{ id: string; edge: 'before' | 'after' } | null>(null);
  const clearDrag = () => { setDragged(null); setTarget(null); };
  createEffect(on(() => props.orderStorageKey, key => {
    const saved = readUIStorageJSON<unknown>(key, []);
    setOrder(Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : []);
    clearDrag();
  }));
  const localViews = () => props.localViews ?? props.catalog.views();
  const ordered = createMemo(() => {
    const ids = new Set(localViews().map(view => view.id));
    return [...order().filter(id => ids.delete(id)), ...ids];
  });
  const canMove = () => props.catalog.ready() && !props.query.trim() && ordered().length > 1;
  const move = (id: string, neighbor: string, edge: 'before' | 'after') => {
    if (!canMove() || id === neighbor || !ordered().includes(id) || !ordered().includes(neighbor)) return;
    const next = ordered().filter(key => key !== id);
    next.splice(next.indexOf(neighbor) + Number(edge === 'after'), 0, id);
    setOrder(next);
    writeUIStorageJSON(props.orderStorageKey, next);
  };
  const actions = (id: string) => [
    { id: 'rename', label: i18n.t('terminalWorkspace.renameView'), glyph: Pencil },
    ...(canMove() && ordered()[0] !== id ? [{ id: 'up', label: i18n.t('common.actions.moveUp'), glyph: ArrowUp }] : []),
    ...(canMove() && ordered().at(-1) !== id ? [{ id: 'down', label: i18n.t('common.actions.moveDown'), glyph: ArrowDown }] : []),
    { id: 'delete', label: i18n.t('terminalWorkspace.deleteView'), glyph: Trash },
  ];
  const run = (action: string, id: string) => {
    setContext(null);
    const view = props.catalog.views().find(candidate => candidate.id === id);
    if (!view || !props.catalog.ready()) return;
    if (action === 'rename') { selectNameOnFocus = true; setName(view.name); setEditing(id); }
    else if (action === 'delete') props.onDelete(id);
    else if (action === 'up' || action === 'down') {
      const neighbor = ordered()[ordered().indexOf(id) + (action === 'up' ? -1 : 1)];
      if (neighbor) move(id, neighbor, action === 'up' ? 'before' : 'after');
    }
  };
  const submit = () => { if (editing() && name().trim()) { props.onRename(editing()!, name().trim()); setEditing(null); } };
  const visible = createMemo(() => {
    const matches = new Set(localViews().filter(view => view.name.toLocaleLowerCase().includes(props.query.trim().toLocaleLowerCase())).map(view => view.id));
    return ordered().filter(id => matches.has(id));
  });
  return <section class="terminal-view-list" aria-label={i18n.t('terminalWorkspace.views')} data-terminal-view-list>
    <div class="terminal-view-list-heading">
      <span class="flex items-center">{i18n.t('terminalWorkspace.views')}<Show when={props.catalog.pending() && !props.catalog.error()}><span class="ml-2" role="status" title={i18n.t('terminalWorkspace.savingViews')} aria-label={i18n.t('terminalWorkspace.savingViews')}><Refresh class="h-3 w-3 animate-spin motion-reduce:animate-none" /></span></Show></span>
      <TerminalNewViewPicker disabled={props.disabled || !props.catalog.ready() || Boolean(props.catalog.error()) || props.catalog.views().length >= terminalViewLimit} onSelect={props.onNew} />
    </div>
    <Show when={props.catalog.error()}>
      <div role="alert" class="terminal-view-error"><span>{i18n.t('terminalWorkspace.viewSaveError')}</span><Button variant="ghost" size="sm" disabled={props.catalog.saving()} onClick={() => void props.catalog.reload()}>{i18n.t('terminalWorkspace.reloadViews')}</Button></div>
    </Show>
    <div class="terminal-view-list-items">
      <TerminalSidebarRows ids={props.catalog.ready() && !localViews().length ? [''] : visible()}>{id => {
        if (!id) return <p class="terminal-view-empty">{i18n.t('terminalWorkspace.viewsEmpty')}</p>;
        // Layout computations can run after removal but before the list disposes
        // this row. Keep its last visual snapshot. Actions look up the live ID.
        const initial = localViews().find(item => item.id === id);
        if (!initial) return null;
        const view = createMemo<typeof initial>(previous => localViews().find(item => item.id === id) ?? previous, initial);
        return <div class="terminal-view-row" classList={{ 'terminal-view-selected': props.activeId === id }} data-terminal-view-row={id}
        data-drag-source={dragged() === id || undefined} data-drop-edge={target()?.id === id ? target()?.edge : undefined}
        onDragOver={event => {
          if (!dragged() || !canMove()) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
          const rect = event.currentTarget.getBoundingClientRect();
          const edge = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          setTarget(dragged() === id ? null : { id, edge });
        }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(null); }}
        onDrop={event => {
          const source = dragged();
          const intent = target();
          if (!source || intent?.id !== id) return;
          event.preventDefault();
          clearDrag();
          move(source, id, intent.edge);
        }}
        onContextMenu={event => {
          if (!props.catalog.ready()) return;
          event.preventDefault(); event.stopPropagation();
          const anchor = event.currentTarget.querySelector<HTMLButtonElement>('[data-terminal-view-id]')!;
          const rect = anchor.getBoundingClientRect();
          setContext({ id, x: event.clientX || rect.left, y: event.clientY || rect.bottom, anchor });
        }}>
        <TerminalLayoutPicker compact viewId={id} layout={view().layout} choices={props.arrangements(id)} disabled={props.disabled}
          label={i18n.t('terminalWorkspace.adjustViewLayout', { name: view().name })} onSelect={choice => props.onArrange(choice, id)} />
        <button type="button" class="terminal-view-select" draggable={canMove()} aria-pressed={props.activeId === id} onClick={() => props.onSelect(id)} title={view().name} data-terminal-view-id={id}
          onDragStart={event => {
            if (!canMove() || !event.dataTransfer) { event.preventDefault(); return; }
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-redeven-terminal-view', id);
            setDragged(id);
          }} onDragEnd={clearDrag}>
          <span class="truncate">{view().name}</span>
        </button>
        <Dropdown align="end" disabled={!props.catalog.ready()} triggerAriaLabel={i18n.t('terminalWorkspace.viewActions', { name: view().name })}
          triggerClass="terminal-view-actions" trigger={<MoreHorizontal class="h-3.5 w-3.5" />}
          items={actions(id).map(({ id: action, label, glyph: Icon }) => ({ id: action, label, icon: () => <Icon class="h-3.5 w-3.5" />, tone: action === 'delete' ? 'danger' : 'default' }))}
          onSelect={action => run(action, id)} />
      </div>; }}</TerminalSidebarRows>
    </div>
    <Show when={context()} keyed>{menu => <Show when={props.catalog.ready() && visible().includes(menu.id) && localViews().find(view => view.id === menu.id)}>{view =>
      <FloatingContextMenu id={props.contextMenuId} x={menu.x} y={menu.y} focusAnchor={menu.anchor} menuRef={props.menuRef} restoreFocusOnEscape
        ariaLabel={i18n.t('terminalWorkspace.viewActions', { name: view().name })} onDismiss={() => setContext(null)}
        items={actions(menu.id).map(action => ({ id: action.id, kind: 'action', icon: action.glyph, label: action.label, destructive: action.id === 'delete', onSelect: () => run(action.id, menu.id) }))} />
    }</Show>}</Show>
    <Show when={props.catalog.saving()}><span class="sr-only" role="status">{i18n.t('terminalWorkspace.savingViews')}</span></Show>
    <Dialog open={editing() !== null} onOpenChange={open => { if (!open) setEditing(null); }} title={i18n.t('terminalWorkspace.renameView')}
      footer={<div class="flex justify-end gap-2"><Button variant="outline" size="sm" onClick={() => setEditing(null)}>{i18n.t('common.actions.cancel')}</Button><Button size="sm" onClick={submit} disabled={!name().trim()}>{i18n.t('common.actions.confirm')}</Button></div>}>
      <label class="block text-xs">{i18n.t('terminalWorkspace.viewLabel')}<input data-floe-control="input" class="mt-2 h-9 w-full rounded-md border border-border bg-background px-3" value={name()} maxlength={64} data-floe-autofocus onFocus={event => { if (selectNameOnFocus) { selectNameOnFocus = false; event.currentTarget.select(); } }} onInput={event => setName(event.currentTarget.value)} onKeyDown={event => { if (event.key === 'Enter') submit(); }} /></label>
    </Dialog>
  </section>;
}
