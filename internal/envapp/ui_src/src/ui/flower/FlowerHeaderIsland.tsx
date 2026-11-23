import { For, Show, createEffect, onCleanup, onMount } from 'solid-js';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronUp, Clock3 } from 'lucide-solid';
import { IslandGlyph } from '../../../../../flower_ui/src/icons/IslandGlyph';
import { islandRowNeedsInput, type FlowerIslandActions, type FlowerIslandRow } from '../../../../../flower_ui/src/flowerIslandOverview';
import { useI18n } from '../i18n';
import { formatSpeed } from '../utils/monitorNetworkSpeed';
import type { IslandDeviceReadings } from './islandDeviceReadings';
import { installIslandMotion } from './islandMotion';
import './flower-header-island.css';

export type IslandPage = 'compact' | 'notice' | 'recent' | 'list' | 'chat';
export type IslandFilter = 'all' | 'active' | 'unread';
type Counts = Readonly<{ active: number; unread: number }>;

function Signal(props: { counts: Counts; readings?: IslandDeviceReadings | null }) {
  const i18n = useI18n();
  return <span class="flower-island-signal">
    <Show when={props.counts.active || props.counts.unread} fallback={<span class="flower-island-meter" aria-hidden="true" style={{ '--meter-value': `${Math.min(100, props.readings?.cpuUsage ?? 0)}%` }}/> }><span class="flower-island-bars" aria-hidden="true"><i/><i/><i/></span></Show>
    <Show when={props.counts.active}><span class="flower-island-count"><b>{i18n.formatNumber(props.counts.active)}</b> {i18n.t('flowerIsland.active')}</span></Show>
    <Show when={props.counts.unread}><span class="flower-island-count" data-unread><b>{i18n.formatNumber(props.counts.unread)}</b> {i18n.t('flowerSurface.threadList.unread')}</span></Show>
    <Show when={!props.counts.active && !props.counts.unread}><span class="flower-island-vitals">
      <span title={i18n.t('runtimeMonitor.cpuUsage')}>{i18n.t('containers.stats.cpu')} <b>{props.readings ? i18n.formatNumber(props.readings.cpuUsage / 100, { style: 'percent', maximumFractionDigits: 0 }) : '—'}</b></span>
      <span title={i18n.t('runtimeMonitor.upload')}><ArrowUp size={12}/><b>{props.readings ? formatSpeed(props.readings.networkSpeedSent, true) : '—'}</b></span>
      <span title={i18n.t('runtimeMonitor.download')}><ArrowDown size={12}/><b>{props.readings ? formatSpeed(props.readings.networkSpeedReceived, true) : '—'}</b></span>
    </span></Show>
  </span>;
}

export function FlowerHeaderAnchor(props: { counts: Counts; ref: (el: HTMLDivElement) => void }) {
  return <div ref={props.ref} data-flower-header-anchor aria-hidden="true"><Signal counts={props.counts}/></div>;
}

function EventLine(props: { row: FlowerIslandRow; status: string }) {
  const i18n = useI18n();
  const tone = () => islandRowNeedsInput(props.row) || props.row.status === 'failed' ? 'attention' : props.row.status === 'success' ? 'done' : props.row.status === 'running' ? 'active' : 'neutral';
  return <>
    <span class="flower-island-state" data-tone={tone()}>
      {tone() === 'done' ? <IslandGlyph kind="done" size={14}/> : tone() === 'attention' ? <IslandGlyph kind="attention" size={14}/> : tone() === 'active' ? <span class="flower-island-bars" aria-hidden="true"><i/><i/><i/></span> : <Clock3 size={12}/>}
      {props.status}
    </span>
    <span class="flower-island-title" title={props.row.title}>{props.row.title}</span>
    <Show when={props.row.unread}><i class="flower-island-unread" aria-label={i18n.t('flowerSurface.threadList.unread')}/></Show>
    <ChevronRight size={12} class="flower-island-forward"/>
  </>;
}

export function FlowerHeaderIsland(props: {
  page: IslandPage; counts: Counts; readings: IslandDeviceReadings | null; rows: readonly FlowerIslandRow[]; journal: readonly FlowerIslandRow[];
  filter: IslandFilter; onFilter: (filter: IslandFilter) => void;
  conversation?: FlowerIslandActions; onDraftHeight: (height: number) => void;
  canCompose: boolean; onPage: (page: 'compact' | 'recent' | 'list') => void;
  onThread: (id: string) => void; onCompose: () => void; onResume: () => void; host: (element: HTMLElement) => void;
  triggerRef: (element: HTMLButtonElement) => void;
}) {
  const i18n = useI18n();
  let pending: ReturnType<typeof setTimeout> | undefined;
  let root!: HTMLDivElement;
  let skin!: HTMLDivElement;
  let scene!: HTMLDivElement;
  let trigger!: HTMLButtonElement;
  let spine!: HTMLDivElement;
  let rowID = '';
  let listOffset = 0;
  onMount(() => onCleanup(installIslandMotion(root.closest<HTMLElement>('[data-floe-bottom-bar-companion]')!, skin, scene)));
  const draftBody = () => props.page === 'chat' ? props.conversation?.draftBody() : undefined;
  createEffect(() => {
    const body = draftBody();
    if (!body) return;
    const observer = new ResizeObserver(([entry]) => {
      const height = entry.borderBoxSize[0]?.blockSize ?? body.offsetHeight;
      if (height > 0) props.onDraftHeight(Math.ceil(height + spine.offsetHeight + 2));
    });
    observer.observe(body, { box: 'border-box' });
    onCleanup(() => observer.disconnect());
  });
  const cancel = () => clearTimeout(pending);
  onCleanup(cancel);
  createEffect(() => { if (props.page === 'compact') { rowID = ''; listOffset = 0; } cancel(); });
  const status = (row: FlowerIslandRow) => {
    switch (row.status) {
      case 'waiting_user': return i18n.t('flowerSurface.threadList.statusWaitingUser');
      case 'waiting_approval': return i18n.t('flowerSurface.threadList.statusWaitingApproval');
      case 'running': return i18n.t('flowerSurface.threadList.statusRunning');
      case 'failed': return i18n.t('flowerSurface.threadList.statusFailed');
      case 'canceled': return i18n.t('flowerSurface.threadList.statusCanceled');
      case 'success': return i18n.t('flowerSurface.threadList.statusSuccess');
      default: return i18n.t(row.queued ? 'shell.flowerCompanion.threadSwitcher.queued' : 'flowerSurface.threadList.statusIdle');
    }
  };
  const notice = () => props.page === 'notice' ? props.journal[0] : undefined;
  const close = () => { props.onPage('compact'); trigger.focus({ preventScroll: true }); };
  const back = () => {
    props.onPage('list');
    const list = root.querySelector<HTMLElement>('.flower-island-list');
    if (list) list.scrollTop = listOffset;
    const row = rowID && list?.querySelector<HTMLButtonElement>(`[data-island-thread="${CSS.escape(rowID)}"]`);
    (row || root.querySelector<HTMLButtonElement>('[aria-pressed="true"]') || trigger).focus({ preventScroll: true });
  };
  const activate = () => {
    cancel();
    const latest = notice();
    if (latest) props.onThread(latest.id);
    else if (props.page === 'compact') props.onPage('recent');
    else if (props.page === 'list') close();
    else props.onPage('list');
  };
  const overview = () => props.page === 'recent' || props.page === 'list';
  return <div ref={root} class="flower-island" data-island-page={props.page} data-compact-draft={draftBody() ? '' : undefined}
    onPointerEnter={event => {
      cancel();
      if (event.pointerType === 'mouse' && (props.page === 'compact' || props.page === 'notice')) pending = setTimeout(() => props.onPage('recent'), 300);
    }}
    onPointerLeave={() => {
      cancel();
      if (props.page === 'recent' && !root.contains(document.activeElement)) pending = setTimeout(() => props.onPage('compact'), 420);
    }}
    onFocusOut={event => { if (props.page === 'recent' && event.relatedTarget instanceof Node && !root.contains(event.relatedTarget) && !root.matches(':hover')) props.onPage('compact'); }}>
    <div ref={skin} class="flower-island-shell" aria-hidden="true"/>
    <div ref={scene} class="flower-island-scene">
    <div ref={spine} class="flower-island-spine">
      <Show when={props.page === 'chat'}><button type="button" class="flower-island-back" data-island-back
        aria-label={`${i18n.t('common.actions.back')}: ${i18n.t('flowerSurface.threadList.title')}`} onClick={back}><ChevronLeft size={14}/>{i18n.t('flowerSurface.threadList.title')}</button>
        <span class="flower-island-heading" title={props.conversation?.title() || undefined}>{props.conversation?.title() || i18n.t('shell.flowerCompanion.threadSwitcher.newConversation')}</span></Show>
      <button type="button" ref={element => { trigger = element; props.triggerRef(element); }} class="flower-island-trigger" classList={{ 'flower-island-row': Boolean(notice()) }}
        hidden={props.page === 'chat'}
        aria-label={notice() ? `${status(notice()!)}: ${notice()!.title}` : props.counts.active || props.counts.unread ? `${i18n.t('flowerSurface.threadList.title')}: ${i18n.t('flowerIsland.active')} ${props.counts.active}, ${i18n.t('flowerSurface.threadList.unread')} ${props.counts.unread}` : i18n.t('flowerSurface.threadList.title')}
        aria-describedby={props.page === 'compact' && props.readings && !props.counts.active && !props.counts.unread ? 'flower-island-readings' : undefined}
        aria-controls="flower-island-content" aria-expanded={props.page !== 'compact'} onClick={activate}
        onKeyDown={event => { if (event.key === 'ArrowDown' && (props.page === 'compact' || props.page === 'notice')) { event.preventDefault(); cancel(); props.onPage('recent'); } }}>
        <Show when={notice()} fallback={<Show when={props.page === 'chat' || props.page === 'list' || (props.page === 'recent' && !props.counts.active && !props.counts.unread) || (props.page === 'recent' && !props.journal.length)} fallback={<Signal counts={props.counts} readings={props.readings}/>}>
          <IslandGlyph kind="threads" size={16}/>{i18n.t(props.page === 'recent' ? props.journal.length ? 'flowerIsland.recent' : 'flowerIsland.quiet' : 'flowerSurface.threadList.title')}
        </Show>}>{row => <EventLine row={row()} status={status(row())}/>}</Show>
      </button>
      <Show when={overview() || props.page === 'chat'}><div class="flower-island-actions">
        <Show when={props.page === 'recent'}><button type="button" class="flower-island-tool flower-island-link" title={i18n.t('flowerSurface.threadList.title')} aria-label={i18n.t('flowerSurface.threadList.title')} onClick={() => props.onPage('list')}><IslandGlyph kind="list"/></button></Show>
        <Show when={overview()}><button type="button" class="flower-island-tool" data-island-resume title={i18n.t('flowerIsland.resume')} aria-label={i18n.t('flowerIsland.resume')} onClick={props.onResume}><IslandGlyph kind="threads"/></button></Show>
        <Show when={props.page === 'list'}><button type="button" class="flower-island-tool" disabled={!props.canCompose} title={i18n.t('shell.flowerCompanion.threadSwitcher.newConversation')} aria-label={i18n.t('shell.flowerCompanion.threadSwitcher.newConversation')} onClick={props.onCompose}><IslandGlyph kind="compose"/></button></Show>
        <Show when={props.page === 'chat'}><For each={props.conversation?.tools()}>{tool => <button type="button" class="flower-island-tool" data-island-action={tool.id} title={tool.label} aria-label={tool.label} disabled={tool.disabled} onClick={event => tool.run(event.currentTarget)}>{tool.icon()}</button>}</For></Show>
        <Show when={props.page !== 'recent'}><button type="button" class="flower-island-tool" data-island-collapse title={i18n.t('shell.flowerCompanion.collapse')} aria-label={i18n.t('shell.flowerCompanion.collapse')} onClick={close}><ChevronUp size={14}/></button></Show>
      </div></Show>
    </div>
    <div id="flower-island-content" class="flower-island-content" hidden={props.page === 'compact' || props.page === 'notice'}>
      <Show when={props.page === 'list'}><div class="flower-island-filters"><For each={['all', 'active', 'unread'] as const}>{key => <button type="button" aria-pressed={props.filter === key} onClick={() => props.onFilter(key)}>{i18n.t(key === 'all' ? 'flowerIsland.all' : key === 'active' ? 'flowerIsland.active' : 'flowerSurface.threadList.unread')}</button>}</For></div></Show>
      <Show when={overview()}><div class="flower-island-list" aria-label={i18n.t(props.page === 'recent' ? 'flowerIsland.recent' : 'flowerSurface.threadList.title')}>
        <For each={props.rows} fallback={<Show when={props.page === 'list'}><p>{i18n.t('shell.flowerCompanion.threadSwitcher.empty')}</p></Show>}>{row => <button type="button" class="flower-island-row" data-island-thread={row.id} onClick={event => { rowID = row.id; listOffset = props.page === 'list' ? event.currentTarget.parentElement!.scrollTop : 0; props.onThread(row.id); }}><EventLine row={row} status={status(row)}/></button>}</For>
      </div></Show>
      <div ref={props.host} class="flower-island-chat" hidden={props.page !== 'chat'} inert={props.page !== 'chat'}/>
    </div>
    </div>
    <Show when={props.page === 'compact' && props.readings && !props.counts.active && !props.counts.unread && props.readings}>{sample => <span class="sr-only" id="flower-island-readings">{i18n.t('runtimeMonitor.cpuUsage')} {i18n.formatNumber(sample().cpuUsage / 100, { style: 'percent' })}, {i18n.t('runtimeMonitor.upload')} {formatSpeed(sample().networkSpeedSent)}, {i18n.t('runtimeMonitor.download')} {formatSpeed(sample().networkSpeedReceived)}</span>}</Show>
    <span class="sr-only" role="status">{notice() ? `${status(notice()!)}: ${notice()!.title}` : ''}</span>
  </div>;
}
