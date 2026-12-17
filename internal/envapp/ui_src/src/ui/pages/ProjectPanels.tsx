import { batch, createMemo, createSignal, createUniqueId, For, Show, type JSX } from 'solid-js';
import { useResizeObserver } from '@floegence/floe-webapp-core';
import { ResizeHandle } from '@floegence/floe-webapp-core/layout';
import { Dropdown, Tabs, type DropdownItem } from '@floegence/floe-webapp-core/ui';
import { ArrowLeft, Link, Pencil, Plus } from '@floegence/floe-webapp-core/icons';
import { PanelRight } from 'lucide-solid';
import { ActivityBarTerminalIcon } from '../icons/ActivityBarDockIcons';
import { useI18n } from '../i18n';
import { projectFeatures, type Feature } from './ProjectChrome';

const panelFeatures = projectFeatures.filter(entry => entry.id !== 'automation' && entry.id !== 'overview');
const shortcuts = panelFeatures.filter(entry => ['repositories','terminals','settings'].includes(entry.id));
const minimum = 352;
const chatWidth = 410;

export function createProjectPanels(options: {
  full: () => Feature | undefined;
  focusChat: () => void;
  select: (action: () => void) => void;
}) {
  const i18n = useI18n();
  const prefix = createUniqueId();
  const [tabs, setTabs] = createSignal<Feature[]>([]);
  const [current, setCurrent] = createSignal<Feature>();
  const [collapsed, setCollapsed] = createSignal(false);
  const [root, setRoot] = createSignal<HTMLElement>();
  const size = useResizeObserver(root, {preserveWhenHidden:true});
  const available = () => size()?.width || root()?.clientWidth || 0;
  const compact = () => available() < minimum + chatWidth;
  const [preferred, setPreferred] = createSignal<number>();
  const maximum = () => Math.max(minimum, Math.floor(available() - chatWidth));
  const width = () => Math.min(maximum(), Math.max(minimum, preferred() ?? Math.round(Math.min(620, available() * .44))));
  const visible = () => !!current() && !collapsed() && !options.full();
  const covered = () => visible() && compact();
  const active = () => options.full() ?? (visible() ? current() : undefined);
  const mounted = createMemo(() => {
    const full = options.full();
    return full && !tabs().includes(full) ? [...tabs(), full] : tabs();
  });
  const tabID = (id: Feature) => prefix + '-tab-' + id;
  const bodyID = (id: Feature) => prefix + '-body-' + id;
  const entries = createMemo(() => tabs().map(id => {
    const entry = panelFeatures.find(item => item.id === id)!;
    const label = i18n.t(id === 'repositories' ? 'projects.repositoryContext' : entry.label);
    return {id, label, title:i18n.t(entry.label), domId:tabID(id), panelId:bodyID(id), icon:<entry.icon size={15} />,
      closable:true, closeLabel:i18n.t('filePreview.closeTab',{name:label})};
  }));
  let returnTarget: HTMLElement | undefined;
  function focusTab() {
    const id = current();
    if (visible() && id) document.getElementById(tabID(id))?.focus({preventScroll:true});
  }
  function open(id: Feature) {
    if (!panelFeatures.some(entry => entry.id === id)) return;
    const trigger = document.activeElement;
    if (trigger instanceof HTMLElement && trigger.closest('.pr-conversation,.pr-start')) returnTarget = trigger;
    else if (!visible()) returnTarget = undefined;
    batch(() => {
      if (!tabs().includes(id)) setTabs(list => [...list,id]);
      setCurrent(id);
      setCollapsed(false);
    });
    options.select(focusTab);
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
  function close(id: string) {
    const index = tabs().findIndex(item => item === id);
    if (index < 0) return;
    const next = tabs().filter(item => item !== id);
    batch(() => {
      if (current() === id) setCurrent(next[index] ?? next[index - 1]);
      setTabs(next);
    });
    if (next.length) queueMicrotask(focusTab);
    else restore();
  }
  function reset() {
    setCurrent(undefined);
    setTabs([]);
    setCollapsed(false);
    returnTarget = undefined;
  }
  function resize(change: number) {
    setPreferred(Math.max(minimum,Math.min(maximum(),width() - change)));
  }
  function handleResize(event: KeyboardEvent) {
    const delta = event.key === 'ArrowLeft' ? -10 : event.key === 'ArrowRight' ? 10
      : event.key === 'Home' ? width() - minimum : event.key === 'End' ? width() - maximum() : undefined;
    if (delta === undefined && event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    if (delta === undefined) setPreferred(undefined);
    else resize(delta);
  }
  function Reveal() {
    return <Show when={current() && collapsed() && !options.full()}>
      <button type="button" class="pr-icon pr-panel-reveal" title={i18n.t('projectPanels.show')} aria-label={i18n.t('projectPanels.show')}
        onClick={() => open(current()!)}><PanelRight size={16} /></button>
    </Show>;
  }
  function Panels(props: {render: (feature: Feature) => JSX.Element}) {
    const menu = () => panelFeatures.map(entry => ({id:entry.id,label:i18n.t(entry.label),icon:() => <entry.icon size={15} />}));
    const select = (id: string) => {
      const entry = panelFeatures.find(item => item.id === id);
      if (entry) open(entry.id);
    };
    const hideLabel = () => i18n.t(compact() ? 'flowerChat.subagents.backToChat' : 'projectPanels.hide');
    return <Show when={mounted().length}>
      <div id={prefix} hidden={!active()} class="pr-panels" classList={{'pr-panels--full':!!options.full(),'pr-panels--cover':covered()}}
        style={{'--pr-panel-width':width() + 'px'}}>
        <Show when={visible()}>
          <Show when={!compact()}>
            <div role="separator" tabindex="0" class="pr-resize pr-panel-resize" aria-orientation="vertical" aria-controls={prefix}
              aria-valuemin={minimum} aria-valuemax={maximum()} aria-valuenow={Math.round(width())} aria-label={i18n.t('terminalWorkspace.resize')}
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
            <Tabs class="pr-panel-tabs" size="sm" ariaLabel={i18n.t('projectPanels.title')} items={entries()} activeId={current()}
              activationTiming="immediate" onChange={id => setCurrent(tabs().find(item => item === id) ?? current())}
              labels={{scrollLeft:i18n.t('filePreview.previousTab'),scrollRight:i18n.t('filePreview.nextTab')}} onClose={close}
              features={{containerBorder:false,indicator:{mode:'none'},closeButton:{dangerHover:false}}}
              slotClassNames={{tab:'pr-panel-tab',closeButton:'pr-panel-close'}} />
            <Dropdown align="end" triggerClass="pr-icon" triggerAriaLabel={i18n.t('projectPanels.add')} trigger={<Plus size={16} />}
              items={menu} value={current()} onSelect={select} />
          </div>
        </Show>
        <For each={mounted()}>{id => <div class={'pr-main pr-panel-body ' + (id === 'automation' || id === 'terminals' ? 'pr-main--live' : 'pr-main--page')}
          id={bodyID(id)} role={visible() ? 'tabpanel' : undefined} aria-labelledby={visible() ? tabID(id) : undefined}
          hidden={active() !== id} inert={active() !== id} tabindex={visible() ? 0 : -1}>{props.render(id)}</div>}</For>
      </div>
    </Show>;
  }
  function uncover() {
    if (compact()) setCollapsed(true);
  }
  return {setRoot, covered, active, reset, open, uncover, Reveal, Panels};
}

export function ProjectShortcuts(props: {
  active?:Feature;
  count:number;
  writable:boolean;
  executable:boolean;
  repositories:{id:string;name:string;path:string}[];
  open:(id:Feature)=>void;
  edit:(kind:'repository'|'project'|'remote')=>void;
  terminal:(id:string)=>void;
}) {
  const i18n = useI18n();
  function items(entry:typeof shortcuts[number]): DropdownItem[] {
    const actions:DropdownItem[] = [{id:entry.id,label:i18n.t(entry.label),icon:() => <entry.icon size={15} />}];
    if (entry.id === 'repositories' && props.writable) {
      actions.push({id:'repository',label:i18n.t('projects.addRepo'),icon:() => <Plus size={15} />},
        {id:'remote',label:i18n.t('projectSources.remote'),icon:() => <Link size={15} />});
    }
    if (entry.id === 'settings' && props.writable) actions.push({id:'project',label:i18n.t('projects.editProject'),icon:() => <Pencil size={15} />});
    if (entry.id === 'terminals' && props.executable) {
      const counts = new Map<string,number>();
      for (const repo of props.repositories) counts.set(repo.name,(counts.get(repo.name) ?? 0) + 1);
      for (const repo of props.repositories) {
        const label = i18n.t('git.changes.openInTerminal') + ' · ' + (counts.get(repo.name) === 1 ? repo.name : repo.path);
        actions.push({id:'launch:'+repo.id,label,icon:() => <span class="pr-launch" title={i18n.t('git.changes.openInTerminal') + ' · ' + repo.path}><ActivityBarTerminalIcon size={15} /></span>});
      }
      if (!props.repositories.length && props.writable) actions.push({id:'repository',label:i18n.t('projects.addRepo'),icon:() => <Plus size={15} />});
    }
    return actions;
  }
  return <For each={shortcuts}>{entry => <Dropdown align="start" triggerAriaLabel={i18n.t(entry.label)}
    triggerClass="pr-icon pr-shortcut" items={() => items(entry)}
    trigger={<span class="pr-shortcut-icon" title={i18n.t(entry.label)} data-current={props.active === entry.id}>
      <entry.icon size={17} /><Show when={entry.id === 'repositories' && props.count}><span>{props.count}</span></Show>
    </span>}
    onSelect={value => {
      if (value === entry.id) props.open(entry.id);
      else if (value === 'repository' || value === 'project' || value === 'remote') props.edit(value);
      else if (entry.id === 'terminals' && value.startsWith('launch:')) props.terminal(value.slice(7));
    }} />}</For>;
}
