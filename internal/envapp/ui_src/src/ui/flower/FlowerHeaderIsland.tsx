import { For, Show, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { AudioLines, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, PenLine, CircleCheck, CircleAlert, CircleDot, Clock3, MessageSquareText } from 'lucide-solid';
import { FlowerIcon } from '../../../../../flower_ui/src/icons/FlowerIcon';
import { islandRowActive, islandRowNeedsInput, type FlowerIslandRow } from '../../../../../flower_ui/src/flowerIslandOverview';
import { useI18n } from '../i18n';
import './flower-header-island.css';

export type IslandPage = 'compact' | 'notice' | 'recent' | 'list' | 'chat';

export function FlowerHeaderIsland(props: {
  page: IslandPage; rows: readonly FlowerIslandRow[]; journal: readonly FlowerIslandRow[];
  canCompose: boolean; onPage: (page: 'compact' | 'recent' | 'list') => void;
  onThread: (id: string) => void; onCompose: () => void; onResume: () => void; host: (element: HTMLElement) => void;
  triggerRef: (element: HTMLButtonElement) => void;
}) {
  const i18n = useI18n();
  const [filter, setFilter] = createSignal<'all' | 'active' | 'unread'>('all');
  const activeCount = createMemo(() => props.rows.filter(islandRowActive).length);
  const unreadCount = createMemo(() => props.rows.filter(row => row.unread).length);
  const countLabel = (count: number) => count > 99 ? '99+' : i18n.formatNumber(count);
  const rows = createMemo(() => props.page === 'notice' ? props.journal.slice(0, 1) : props.page === 'recent' ? props.journal.slice(0, 3) : props.page !== 'list' ? [] : props.rows.filter(row => filter() === 'all' || (filter() === 'active' ? islandRowActive(row) : row.unread)));
  let hover: ReturnType<typeof setTimeout> | undefined;
  let leave: ReturnType<typeof setTimeout> | undefined;
  let root!: HTMLDivElement;
  let trigger!: HTMLButtonElement;
  const cancel = () => { clearTimeout(hover); clearTimeout(leave); };
  onCleanup(cancel);
  createEffect(() => { if (props.page === 'compact') { setFilter('all'); cancel(); } });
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
  const close = () => { props.onPage('compact'); trigger.focus({ preventScroll: true }); };
  return <div ref={root} class="flower-island" data-island-page={props.page}
    onPointerEnter={event => { cancel(); if (event.pointerType === 'mouse' && (props.page === 'compact' || props.page === 'notice')) hover = setTimeout(() => props.onPage('recent'), 170); }}
    onPointerLeave={() => { cancel(); if (props.page === 'recent' && !root.contains(document.activeElement)) leave = setTimeout(() => props.onPage('compact'), 240); }}
    onFocusOut={event => { if (props.page === 'recent' && event.relatedTarget instanceof Node && !root.contains(event.relatedTarget) && !root.matches(':hover')) props.onPage('compact'); }}>
    <div class="flower-island-spine"><button type="button" ref={element => { trigger = element; props.triggerRef(element); }}
      class="flower-island-trigger" aria-label={`${i18n.t('shell.nav.flower')}: ${i18n.t('flowerIsland.active')} ${activeCount()}, ${i18n.t('flowerSurface.threadList.unread')} ${unreadCount()}`}
      aria-controls="flower-island-content" aria-expanded={props.page !== 'compact'}
      onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); cancel(); props.onPage('recent'); } }}
      onClick={() => { cancel(); if (props.page === 'notice' && props.journal[0]) props.onThread(props.journal[0].id); else if (props.page === 'compact') props.onPage('recent'); else if (props.page === 'recent' || props.page === 'chat') props.onPage('list'); else close(); }}>
      <FlowerIcon class="flower-island-mark"/><span class="flower-island-seam" aria-hidden="true"/>
      <span class="flower-island-counter" aria-hidden="true"><Show when={activeCount()} fallback={<i data-tone="quiet"/>}><AudioLines class="flower-island-meter" size={11}/></Show>{countLabel(activeCount())}</span>
      <Show when={unreadCount()}><span class="flower-island-counter" aria-hidden="true"><i data-tone="unread"/>{countLabel(unreadCount())}</span></Show>
      <Show when={props.page === 'compact' && !unreadCount()}><ChevronDown size={11}/></Show></button>
      <Show when={props.page !== 'compact'}><div class="flower-island-actions"><Show when={props.page === 'recent' || props.page === 'list'}><button class="flower-island-tool" data-island-resume type="button" aria-label={i18n.t('flowerIsland.resume')} title={i18n.t('flowerIsland.resume')} onClick={props.onResume}><MessageSquareText size={15}/></button></Show><button class="flower-island-tool" type="button" aria-label={i18n.t('shell.flowerCompanion.collapse')} title={i18n.t('shell.flowerCompanion.collapse')} onClick={close}><ChevronUp size={15}/></button></div></Show></div>
    <div id="flower-island-content" class="flower-island-content" hidden={props.page === 'compact'} inert={props.page === 'compact'}>
      <Show when={props.page !== 'compact' && props.page !== 'notice'}><div class="flower-island-heading">
        <Show when={props.page !== 'chat'} fallback={<button type="button" class="flower-island-link" onClick={() => props.onPage('list')}><ChevronLeft size={14}/>{i18n.t('flowerSurface.threadList.title')}</button>}>
          <h2>{i18n.t(props.page === 'recent' ? 'flowerIsland.recent' : 'flowerSurface.threadList.title')}</h2></Show>
        <Show when={props.page === 'recent'}><button type="button" class="flower-island-link" onClick={() => props.onPage('list')}>{i18n.t('flowerSurface.threadList.title')}<ChevronRight size={13}/></button></Show>
        <Show when={props.page === 'list'}><button class="flower-island-tool" type="button" disabled={!props.canCompose} aria-label={i18n.t('shell.flowerCompanion.threadSwitcher.newConversation')} title={i18n.t('shell.flowerCompanion.threadSwitcher.newConversation')} onClick={props.onCompose}><PenLine size={15}/></button></Show>
      </div></Show>
      <Show when={props.page === 'list'}><div class="flower-island-filters"><For each={['all', 'active', 'unread'] as const}>{key => <button type="button" aria-pressed={filter() === key} onClick={() => setFilter(key)}>{i18n.t(key === 'all' ? 'flowerIsland.all' : key === 'active' ? 'flowerIsland.active' : 'flowerSurface.threadList.unread')}</button>}</For></div></Show>
      <Show when={props.page !== 'chat' && props.page !== 'compact'}><div class="flower-island-list"><For each={rows()} fallback={<p>{i18n.t(props.page === 'recent' ? 'flowerIsland.quiet' : 'shell.flowerCompanion.threadSwitcher.empty')}</p>}>{row => <button type="button" class="flower-island-row" onClick={() => props.onThread(row.id)}>
        <span class="flower-island-glyph" data-tone={islandRowNeedsInput(row) || row.status === 'failed' ? 'attention' : row.status === 'success' ? 'done' : 'live'}>{islandRowNeedsInput(row) || row.status === 'failed' ? <CircleAlert size={17}/> : row.status === 'success' ? <CircleCheck size={17}/> : row.queued ? <Clock3 size={17}/> : <CircleDot size={17}/>}</span>
        <span class="flower-island-caption"><strong>{row.title}</strong><small>{status(row)}</small></span><Show when={row.unread}><i class="flower-island-unread" aria-label={i18n.t('flowerSurface.threadList.unread')}/></Show><ChevronRight size={13}/></button>}</For></div></Show>
      <div ref={props.host} class="flower-island-chat" hidden={props.page !== 'chat'} inert={props.page !== 'chat'}/>
    </div><span class="sr-only" role="status">{props.page === 'notice' && props.journal[0] ? `${status(props.journal[0])}: ${props.journal[0].title}` : ''}</span>
  </div>;
}
