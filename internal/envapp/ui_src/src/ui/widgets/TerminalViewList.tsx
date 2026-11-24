import { For, Show, createEffect, createSignal, onCleanup } from 'solid-js';
import { Button, Dropdown } from '@floegence/floe-webapp-core/ui';
import { MoreHorizontal, Pencil, Refresh, Trash } from '@floegence/floe-webapp-core/icons';
import { type SplitWorkspaceArrangement, type SplitWorkspaceLayout } from '@floegence/floe-webapp-core/layout';
import type { TerminalViewCatalog } from '../services/terminalViewCatalog';
import { terminalViewLimit } from '../services/terminalViewLayout';
import { useI18n } from '../i18n';
import { TerminalLayoutPicker, TerminalNewViewPicker } from './TerminalLayoutPicker';
import { Dialog } from '../primitives/EnvAppModal';
import { FloatingContextMenu } from './FloatingContextMenu';

export function TerminalViewList(props: {
  catalog: TerminalViewCatalog;
  localViews?: ReturnType<TerminalViewCatalog['views']>;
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
  const actions = () => [
    { id: 'rename', label: i18n.t('terminalWorkspace.renameView'), glyph: Pencil },
    { id: 'delete', label: i18n.t('terminalWorkspace.deleteView'), glyph: Trash },
  ];
  const run = (action: string, id: string) => {
    setContext(null);
    const view = props.catalog.views().find(candidate => candidate.id === id);
    if (!view || !props.catalog.ready()) return;
    if (action === 'rename') { selectNameOnFocus = true; setName(view.name); setEditing(id); }
    else if (action === 'delete') props.onDelete(id);
  };
  const submit = () => { if (editing() && name().trim()) { props.onRename(editing()!, name().trim()); setEditing(null); } };
  const localViews = () => props.localViews ?? props.catalog.views();
  const visible = () => localViews().filter(view => view.name.toLocaleLowerCase().includes(props.query.trim().toLocaleLowerCase()));
  return <section class="terminal-view-list" aria-label={i18n.t('terminalWorkspace.views')} data-terminal-view-list>
    <div class="terminal-view-list-heading">
      <span class="flex items-center">{i18n.t('terminalWorkspace.views')}<Show when={props.catalog.pending() && !props.catalog.error()}><span class="ml-2" role="status" title={i18n.t('terminalWorkspace.savingViews')} aria-label={i18n.t('terminalWorkspace.savingViews')}><Refresh class="h-3 w-3 animate-spin motion-reduce:animate-none" /></span></Show></span>
      <TerminalNewViewPicker disabled={props.disabled || !props.catalog.ready() || Boolean(props.catalog.error()) || props.catalog.views().length >= terminalViewLimit} onSelect={props.onNew} />
    </div>
    <Show when={props.catalog.error()}>
      <div role="alert" class="terminal-view-error"><span>{i18n.t('terminalWorkspace.viewSaveError')}</span><Button variant="ghost" size="sm" disabled={props.catalog.saving()} onClick={() => void props.catalog.reload()}>{i18n.t('terminalWorkspace.reloadViews')}</Button></div>
    </Show>
    <Show when={props.catalog.ready() && !localViews().length}>
      <p class="terminal-view-empty">{i18n.t('terminalWorkspace.viewsEmpty')}</p>
    </Show>
    <div class="terminal-view-list-items">
      <For each={visible().map(view => view.id)}>{id => { const view = () => props.catalog.views().find(item => item.id === id)!; return <div class="terminal-view-row" classList={{ 'terminal-view-selected': props.activeId === id }} data-terminal-view-row={id}
        onContextMenu={event => {
          if (!props.catalog.ready()) return;
          event.preventDefault(); event.stopPropagation();
          const anchor = event.currentTarget.querySelector<HTMLButtonElement>('[data-terminal-view-id]')!;
          const rect = anchor.getBoundingClientRect();
          setContext({ id, x: event.clientX || rect.left, y: event.clientY || rect.bottom, anchor });
        }}>
        <TerminalLayoutPicker compact viewId={id} layout={view().layout} choices={props.arrangements(id)} disabled={props.disabled}
          label={i18n.t('terminalWorkspace.adjustViewLayout', { name: view().name })} onSelect={choice => props.onArrange(choice, id)} />
        <button type="button" class="terminal-view-select" aria-pressed={props.activeId === id} onClick={() => props.onSelect(id)} title={view().name} data-terminal-view-id={id}>
          <span class="truncate">{view().name}</span>
        </button>
        <Dropdown align="end" disabled={!props.catalog.ready()} triggerAriaLabel={i18n.t('terminalWorkspace.viewActions', { name: view().name })}
          triggerClass="terminal-view-actions" trigger={<MoreHorizontal class="h-3.5 w-3.5" />}
          items={actions().map(({ id: action, label, glyph: Icon }) => ({ id: action, label, icon: () => <Icon class="h-3.5 w-3.5" />, tone: action === 'delete' ? 'danger' : 'default' }))}
          onSelect={action => run(action, id)} />
      </div>; }}</For>
    </div>
    <Show when={context()} keyed>{menu => <Show when={props.catalog.ready() && visible().find(view => view.id === menu.id)}>{view =>
      <FloatingContextMenu id={props.contextMenuId} x={menu.x} y={menu.y} focusAnchor={menu.anchor} menuRef={props.menuRef} restoreFocusOnEscape
        ariaLabel={i18n.t('terminalWorkspace.viewActions', { name: view().name })} onDismiss={() => setContext(null)}
        items={actions().map(action => ({ id: action.id, kind: 'action', icon: action.glyph, label: action.label, destructive: action.id === 'delete', onSelect: () => run(action.id, menu.id) }))} />
    }</Show>}</Show>
    <Show when={props.catalog.saving()}><span class="sr-only" role="status">{i18n.t('terminalWorkspace.savingViews')}</span></Show>
    <Dialog open={editing() !== null} onOpenChange={open => { if (!open) setEditing(null); }} title={i18n.t('terminalWorkspace.renameView')}
      footer={<div class="flex justify-end gap-2"><Button variant="outline" size="sm" onClick={() => setEditing(null)}>{i18n.t('common.actions.cancel')}</Button><Button size="sm" onClick={submit} disabled={!name().trim()}>{i18n.t('common.actions.confirm')}</Button></div>}>
      <label class="block text-xs">{i18n.t('terminalWorkspace.viewLabel')}<input data-floe-control="input" class="mt-2 h-9 w-full rounded-md border border-border bg-background px-3" value={name()} maxlength={64} data-floe-autofocus onFocus={event => { if (selectNameOnFocus) { selectNameOnFocus = false; event.currentTarget.select(); } }} onInput={event => setName(event.currentTarget.value)} onKeyDown={event => { if (event.key === 'Enter') submit(); }} /></label>
    </Dialog>
  </section>;
}
