import { For, Show, Suspense, lazy, createEffect, type Component } from 'solid-js';
import { ArrowLeft, Download, Globe, Highlighter, LayoutDashboard, Search, X, ChevronRight, Package } from '@floegence/floe-webapp-core/icons';
import { NotesOverlayIcon } from '@floegence/floe-webapp-core/notes';
import { localeDisplayName } from './i18n/localeMeta';
import { useI18n } from './i18n';
import type { DownloadManager } from './downloads/types';

const DownloadTaskPanel = lazy(() => import('./downloads/DownloadTaskPanel').then(module => ({ default: module.DownloadTaskPanel })));

export { handleMobileToolsEscape, type MobileToolsPage } from './mobileToolsNavigation';
import type { MobileToolsPage } from './mobileToolsNavigation';

export function MobileShellTools(props: {
  page: MobileToolsPage;
  onPageChange: (page: MobileToolsPage) => void;
  onClose: () => void;
  onSearch: () => void;
  onNotes: () => void;
  onDashboard: () => void;
  onSettings: () => void;
  onPlugins?: () => void;
  manager: DownloadManager;
}) {
  const i18n = useI18n();
  let contentViewport: HTMLDivElement | undefined;
  let closeButton: HTMLButtonElement | undefined;
  createEffect(() => {
    void props.page;
    if (contentViewport) contentViewport.scrollTop = 0;
    if (contentViewport?.closest('[data-floe-mobile-navigation-panel][data-floating-presence="open"]')) {
      closeButton?.focus({ preventScroll: true });
    }
  });
  const badge = () => props.manager.activeCount() || (props.manager.tasks().some(task => task.status === 'failed') ? '!' : '');
  const title = () => props.page === 'downloads' ? i18n.t('uiCopy.downloads.title') : i18n.t('shell.mobileTools.more');
  const entries = (): { id: string; label: string; icon: Component<{ class?: string }>; onClick: () => void; detail?: string | number }[] => [
    { id: 'search', label: i18n.t('shell.mobileTools.search'), icon: Search, onClick: props.onSearch },
    ...(props.onPlugins ? [{ id: 'plugins', label: i18n.t('uiCopy.plugin.panelTitle'), icon: Package, onClick: props.onPlugins }] : []),
    { id: 'notes', label: i18n.t('shell.topbar.notesOverlay'), icon: NotesOverlayIcon, onClick: props.onNotes },
    { id: 'downloads', label: i18n.t('uiCopy.downloads.title'), icon: Download, onClick: () => props.onPageChange('downloads'), detail: badge() },
    ...(i18n.source() === 'browser' ? [{ id: 'language', label: i18n.t('language.label'), icon: Globe,
      onClick: props.onSettings, detail: localeDisplayName(i18n.locale()) }] : []),
    { id: 'appearance', label: i18n.t('shell.themePicker.title'), icon: Highlighter, onClick: props.onSettings },
    { id: 'dashboard', label: i18n.t('shell.topbar.backToDashboard'), icon: LayoutDashboard, onClick: props.onDashboard },
  ];
  return <div class="mobile-shell-tools flex min-h-0 flex-col">
    <header class="flex shrink-0 items-center gap-2 border-b px-3 py-2">
      <Show when={props.page !== 'more'}>
        <button type="button" class="mobile-tools-icon" aria-label={i18n.t('shell.mobileTools.back')}
          onClick={() => props.onPageChange('more')}><ArrowLeft class="h-5 w-5" /></button>
      </Show>
      <h2 class="min-w-0 flex-1 text-base font-semibold">{title()}</h2>
      <button ref={closeButton} type="button" class="mobile-tools-icon" data-floe-autofocus aria-label={i18n.t('common.actions.close')}
        onClick={props.onClose}><X class="h-5 w-5" /></button>
    </header>
    <div ref={contentViewport} class="min-h-0 overflow-y-auto overscroll-contain">
      <Show when={props.page === 'more'}><div class="p-2">
        <For each={entries()}>{entry => <button type="button" data-mobile-tool={entry.id}
          class="mobile-tools-row" onClick={() => entry.onClick()}>
          <entry.icon class="h-5 w-5 shrink-0 text-muted-foreground" />
          <span class="min-w-0 flex-1 text-left">{entry.label}</span>
          <Show when={entry.detail}><span class="max-w-28 truncate text-xs text-muted-foreground">{entry.detail}</span></Show>
          <ChevronRight class="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>}</For>
      </div></Show>
      <Show when={props.page === 'downloads'}><Suspense fallback={<div role="status" class="p-3 text-sm text-muted-foreground">{i18n.t('floeControls.loading')}</div>}><DownloadTaskPanel manager={props.manager} inline /></Suspense></Show>
    </div>
  </div>;
}
