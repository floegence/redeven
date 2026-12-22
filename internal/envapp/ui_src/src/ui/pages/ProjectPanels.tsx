import { batch, createEffect, createMemo, createSignal, createUniqueId, For, on, Show, type JSX } from 'solid-js';
import { useResizeObserver } from '@floegence/floe-webapp-core';
import { ResizeHandle } from '@floegence/floe-webapp-core/layout';
import { createFloatingPresence, Dropdown, Tabs } from '@floegence/floe-webapp-core/ui';
import { ArrowLeft, Link, Pencil, Plus } from '@floegence/floe-webapp-core/icons';
import { Activity, PanelRight } from 'lucide-solid';
import { ActivityBarTerminalIcon } from '../icons/ActivityBarDockIcons';
import { ProjectSourceActions, type SourceActions } from './ProjectSources';
import { useI18n } from '../i18n';
import { projectFeatures, type Feature } from './ProjectChrome';

import { runText } from '../i18n/locales/projectRuns';

type Panel = Feature | 'runs';
const panelFeatures = projectFeatures.filter(entry => entry.id !== 'overview');
const shortcuts = panelFeatures.filter(entry => 'shortcut' in entry);
type Shortcut = Extract<typeof shortcuts[number], {shortcut:'actions'}>['id'];
const minimum = 352;
const chatWidth = 410;

export function createProjectPanels(options: {
  full: () => Feature | undefined;
  focusChat: () => void;
  select: (action: () => void) => void;
  canExpand: (id: Shortcut) => boolean;
}) {
  const i18n = useI18n();
  const prefix = createUniqueId();
  const [tabs, setTabs] = createSignal<Panel[]>([]);
  const [current, setCurrent] = createSignal<Panel>();
  const [collapsed, setCollapsed] = createSignal(false);
  const [root, setRoot] = createSignal<HTMLElement>();
  const size = useResizeObserver(root, {preserveWhenHidden:true});
  const available = () => size()?.width || root()?.clientWidth || 0;
  const compact = () => available() < minimum + chatWidth;
  const [preferred, setPreferred] = createSignal<number>();
  const maximum = () => Math.max(minimum, Math.floor(available() - chatWidth));
  // Resolve the dock and its exit margin in the same layout as the moving rail.
  // Feeding a ResizeObserver measurement back into the width lags by one frame.
  const dockWidth = () => {
    const value = preferred();
    const target = value === undefined ? 'min(620px, round(44%, 1px))' : value + 'px';
    return `clamp(${minimum}px, ${target}, 100% - ${chatWidth}px)`;
  };
  const visible = () => !!current() && !collapsed() && !options.full();
  const covered = () => visible() && compact() && current() !== 'runs';
  const active = () => options.full() ?? (visible() ? current() : undefined);
  const [expanded, setExpanded] = createSignal<Shortcut>();
  createEffect(() => {
    const id = expanded();
    if (id && (id !== active() || options.full() || !options.canExpand(id))) setExpanded(undefined);
  });
  const tabID = (id: Panel) => prefix + '-tab-' + id;
  const bodyID = (id: Panel) => prefix + '-body-' + id;
  function tabEntry(id: Panel) {
    const entry = panelFeatures.find(item => item.id === id);
    const title = entry ? i18n.t(entry.label) : runText[i18n.locale()].title;
    const label = id === 'repositories' ? i18n.t('projects.repositoryContext') : title;
    return {id, label, title, domId:tabID(id), panelId:bodyID(id), icon:entry ? <entry.icon size={15} /> : <Activity size={15} />,
      closable:true, closeLabel:i18n.t('filePreview.closeTab',{name:label})};
  }
  let returnTarget: HTMLElement | undefined;
  function focusTab() {
    const id = current();
    if (visible() && id) document.getElementById(tabID(id))?.focus({preventScroll:true});
  }
  function open(id: Panel, keepFocus = false) {
    if (id !== 'runs' && !panelFeatures.some(entry => entry.id === id)) return;
    const trigger = document.activeElement;
    if (trigger instanceof HTMLElement && trigger.closest('.pr-conversation,.pr-start')) returnTarget = trigger;
    else if (!visible()) returnTarget = undefined;
    batch(() => {
      if (!tabs().includes(id)) setTabs(list => [...list,id]);
      setCurrent(id);
      setCollapsed(false);
    });
    if (!keepFocus) options.select(focusTab);
  }
  function toggleShortcut(id: Shortcut) {
    if (expanded() === id) {
      setExpanded(undefined);
      return;
    }
    batch(() => {
      const expand = options.canExpand(id);
      open(id, expand);
      setExpanded(expand ? id : undefined);
    });
  }
  function restore() {
    queueMicrotask(() => {
      if (returnTarget?.isConnected && returnTarget.getClientRects().length && !returnTarget.closest('[inert]')) returnTarget.focus({preventScroll:true});
      else options.focusChat();
    });
  }
  function collapse() {
    setCollapsed(true);
    restore();
  }
  function close(id: string, moveFocus = true) {
    const index = tabs().findIndex(item => item === id);
    if (index < 0) return;
    const next = tabs().filter(item => item !== id);
    batch(() => {
      if (current() === id) setCurrent(next[index] ?? next[index - 1]);
      setTabs(next);
    });
    if (!moveFocus) return;
    if (next.length) queueMicrotask(focusTab);
    else restore();
  }
  function reorder(ids: string[]) {
    const open = tabs();
    if (ids.length !== open.length || !open.every(id => ids.includes(id))) return;
    setTabs([...open].sort((a,b) => ids.indexOf(a) - ids.indexOf(b)));
  }
  function reset() {
    setExpanded(undefined);
    setCurrent(undefined);
    setTabs([]);
    setCollapsed(false);
    returnTarget = undefined;
  }
  function Reveal() {
    return <Show when={current() && current() !== 'runs' && collapsed() && !options.full()}>
      <button type="button" class="pr-icon pr-panel-reveal" title={i18n.t('projectPanels.show')} aria-label={i18n.t('projectPanels.show')}
        onClick={() => open(current()!)}><PanelRight size={16} /></button>
    </Show>;
  }
  function Panels(props: {render: (feature: Panel, displayed: () => boolean) => JSX.Element}) {
    const [pane, setPane] = createSignal<HTMLDivElement>();
    const composerSize = useResizeObserver(() => active() === 'runs' && compact() ? root()?.querySelector<HTMLElement>('.pr-composer') ?? undefined : undefined);
    const presence = createFloatingPresence({open:visible, element:pane});
    const paneSize = useResizeObserver(() => visible() && !compact() ? pane() : undefined);
    // The accessible size and drag origin include the divider's border.
    const measured = createMemo(on(paneSize, () => pane()?.offsetWidth ?? minimum));
    function resize(change: number) {
      const width = Math.min(maximum(), preferred() ?? measured());
      setPreferred(Math.max(minimum, Math.min(maximum(), width - change)));
    }
    function handleResize(event: KeyboardEvent) {
      switch (event.key) {
        case 'ArrowLeft': resize(-10); break;
        case 'ArrowRight': resize(10); break;
        case 'Home': setPreferred(minimum); break;
        case 'End': setPreferred(maximum()); break;
        case 'Enter': setPreferred(undefined); break;
        default: return;
      }
      event.preventDefault();
      event.stopPropagation();
    }
    // Keep the last tab painted through dismissal, even when it was just deleted.
    // Scope this to the workspace so a Project change always drops the old view.
    const paintedTab = createMemo<Panel | undefined>(previous => visible() ? current()
      : !options.full() && presence.mounted() ? previous : undefined);
    const displayed = () => options.full() ?? paintedTab();
    const headers = createMemo(() => {
      const last = paintedTab();
      return !tabs().length && last ? [last] : tabs();
    });
    const entries = createMemo(() => headers().map(tabEntry));
    // Reordering headers must never move a live panel in the DOM.
    const mounted = createMemo(() => ([...projectFeatures.map(entry => entry.id), 'runs'] as Panel[]).filter(id => id === options.full() || headers().includes(id)));
    const menu = () => panelFeatures.map(entry => ({id:entry.id,label:i18n.t(entry.label),icon:() => <entry.icon size={15} />}));
    const select = (id: string) => {
      const entry = panelFeatures.find(item => item.id === id);
      if (entry) open(entry.id);
    };
    const hideLabel = () => i18n.t(compact() ? 'flowerChat.subagents.backToChat' : 'projectPanels.hide');
    return <Show when={mounted().length}>
      <div ref={setPane} id={prefix} hidden={!active()} inert={!active()} data-floating-presence={presence.state()}
        class="pr-panels" data-workers={paintedTab()==='runs' ? 'true' : undefined}
        onKeyDown={event=>{if (event.key==='Escape' && !event.defaultPrevented && active()==='runs') {event.preventDefault();event.stopPropagation();collapse();}}}
        style={{'--pr-panel-width':dockWidth(),'--pr-editor-height':(composerSize()?.height ?? 140)+'px'}}
        classList={{'pr-panels--full':!!options.full(), 'pr-panels--dock':!!paintedTab() && !compact(), 'pr-panels--cover':!!paintedTab() && compact()}}>
        <Show when={paintedTab()}>
          <Show when={!compact()}>
            <div role="separator" tabindex="0" class="pr-resize pr-panel-resize" aria-orientation="vertical" aria-controls={prefix}
              aria-valuemin={minimum} aria-valuemax={maximum()} aria-valuenow={measured()} aria-label={i18n.t('terminalWorkspace.resize')}
              onKeyDown={handleResize} onDblClick={() => setPreferred(undefined)}>
              <span aria-hidden="true"><ResizeHandle direction="horizontal" class="!w-full !bg-transparent" onResize={delta => {
                const element = root();
                const scale = element?.offsetWidth ? element.getBoundingClientRect().width / element.offsetWidth : 1;
                resize(delta / (scale || 1));
              }} /></span>
            </div>
          </Show>
          <div class="pr-panel-head" onKeyDown={event => {
            if (event.defaultPrevented || !(event.target instanceof HTMLElement) || !event.target.closest('[role=tab]')) return;
            if (event.key === 'Delete' && current()) {event.preventDefault(); close(current()!);}
            if (event.key === 'Escape') {event.preventDefault(); collapse();}
          }}>
            <button class="pr-icon pr-panel-hide" type="button" aria-label={hideLabel()} title={hideLabel()} onClick={collapse}>
              <Show when={compact()} fallback={<PanelRight size={16} />}><ArrowLeft size={16} /></Show>
            </button>
            <Tabs class="pr-panel-tabs" size="sm" ariaLabel={i18n.t('projectPanels.title')} items={entries()} activeId={paintedTab()}
              activationTiming="immediate" onChange={id => setCurrent(tabs().find(item => item === id) ?? current())}
              labels={{scrollLeft:i18n.t('filePreview.previousTab'),scrollRight:i18n.t('filePreview.nextTab')}} onClose={id => close(id)} onReorder={reorder}
              features={{containerBorder:false,indicator:{mode:'none'},closeButton:{dangerHover:false}}}
              slotClassNames={{tab:'pr-panel-tab',closeButton:'pr-panel-close'}} />
            <Dropdown align="end" triggerClass="pr-icon" triggerAriaLabel={i18n.t('projectPanels.add')} trigger={<Plus size={16} />}
              items={menu} value={current()} onSelect={select} />
          </div>
        </Show>
        <For each={mounted()}>{id => <div class={'pr-main pr-panel-body ' + (id === 'automation' || id === 'terminals' ? 'pr-main--live' : 'pr-main--page')}
          id={bodyID(id)} role={visible() ? 'tabpanel' : undefined} aria-labelledby={visible() ? tabID(id) : undefined}
          hidden={displayed() !== id} inert={active() !== id} tabindex={visible() ? 0 : -1}>{props.render(id, () => displayed() === id)}</div>}</For>
      </div>
    </Show>;
  }
  function uncover() {
    if (compact()) setCollapsed(true);
  }
  return {setRoot, compact, collapse, runsID: bodyID('runs'), covered, active, reset, open, uncover, Reveal, Panels, expanded, toggleShortcut, canExpand:options.canExpand};
}

export function ProjectShortcuts(props: Pick<SourceActions,'link'|'add'> & {
  panels: ReturnType<typeof createProjectPanels>;
  count: number;
  busy: boolean;
  repositories: {id:string;name:string;path:string}[];
  edit: (trigger: HTMLButtonElement) => void;
  terminal: (id: string) => void;
}) {
  const i18n = useI18n();
  const groupID = createUniqueId();
  let shelf!: HTMLDivElement;
  const [list, setList] = createSignal<HTMLDivElement>();
  const expanded = props.panels.expanded;
  const size = useResizeObserver(() => expanded() && list()?.isConnected ? list() : undefined);
  const names = createMemo(() => {
    const counts = new Map<string,number>();
    for (const repo of props.repositories) counts.set(repo.name,(counts.get(repo.name) ?? 0) + 1);
    return counts;
  });
  let trigger: HTMLButtonElement | undefined;
  function navigate(event: KeyboardEvent) {
    const id = expanded();
    if (!id || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      props.panels.toggleShortcut(id);
      trigger?.focus({preventScroll:true});
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const actions = Array.from(list()?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []);
    const index = actions.findIndex(button => button === event.target);
    if (index === -1 && (event.key !== 'ArrowUp' || event.target !== trigger)) return;
    event.preventDefault();
    const next = index === -1 ? actions.length - 1 : index + (event.key === 'ArrowUp' ? -1 : 1);
    (actions[next] ?? trigger)?.focus();
  }
  return <>
    <div ref={shelf} class="pr-shortcut-shelf" style={{'--pr-shortcut-height':(expanded() ? size()?.height ?? 0 : 0) + 'px'}} inert={!expanded()} onKeyDown={navigate}>
      <div ref={setList} id={groupID} role="group" aria-labelledby={expanded() ? groupID + '-' + expanded() : undefined}>
        <Show when={expanded()} keyed>{id => <div class="pr-shortcut-actions">
          {(id === 'repositories' || id === 'materials') && <ProjectSourceActions group={id} disabled={props.busy}
            add={props.add} link={props.link} repositoryLabel="projects.addRepo" />}
          <Show when={id === 'settings'}>
            <button type="button" disabled={props.busy} onClick={event => props.edit(event.currentTarget)}><Pencil size={15} /><span>{i18n.t('projects.editProject')}</span></button>
          </Show>
          <Show when={id === 'terminals'}>
            <Show when={props.repositories.length} fallback={
              <button type="button" disabled={props.busy} onClick={event => props.add({kind:'remote'},event.currentTarget)}><Link size={15} /><span>{i18n.t('projectSources.remote')}</span></button>
            }>
              <strong>{i18n.t('git.changes.openInTerminal')}</strong>
              <For each={props.repositories}>{repo => {
                const label = () => names().get(repo.name) === 1 ? repo.name : repo.path;
                return <button type="button" title={repo.path} aria-label={i18n.t('git.changes.openInTerminal') + ' · ' + label()} onClick={() => props.terminal(repo.id)}>
                  <ActivityBarTerminalIcon size={15} /><span class="truncate" dir="auto">{label()}</span>
                </button>;
              }}</For>
            </Show>
          </Show>
        </div>}</Show>
      </div>
    </div>
    <div class="pr-tools" onKeyDown={navigate}>
      <For each={shortcuts}>{entry => {
        const label = () => i18n.t(entry.label);
        const expandable = () => entry.shortcut === 'actions' && props.panels.canExpand(entry.id);
        return <button type="button" class="pr-icon pr-shortcut" id={groupID + '-' + entry.id} title={label()} aria-label={label()}
          aria-pressed={props.panels.active() === entry.id} aria-expanded={expandable() ? expanded() === entry.id : undefined}
          aria-controls={expandable() ? groupID : undefined} onClick={event => {
            trigger = event.currentTarget;
            shelf.scrollTop = 0;
            if (entry.shortcut === 'actions') props.panels.toggleShortcut(entry.id);
            else props.panels.open(entry.id);
          }}>
          <entry.icon size={17} /><Show when={entry.id === 'repositories' && props.count}><span aria-hidden="true">{props.count}</span></Show>
        </button>;
      }}</For>
    </div>
  </>;
}
