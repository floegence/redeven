import { Show, createEffect, createSignal, on } from 'solid-js';
import { Button, Dropdown } from '@floegence/floe-webapp-core/ui';
import { ArrowLeft, ChevronRight, MoreHorizontal } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import './plugin-page-navigation.css';

export type PluginPageDestination = 'workspace' | 'center' | 'history';

/** Shell-owned navigation remains mounted while the lazy page below changes. */
export function PluginWorkspaceNavigation(props: {
  mode: 'activity' | 'workbench';
  page: 'center' | 'history' | 'creation';
  active?: boolean;
  onNavigate: (destination: PluginPageDestination) => Promise<boolean>;
}) {
  const i18n = useI18n();
  const [pending, setPending] = createSignal(false);
  const [menuOpen, setMenuOpen] = createSignal(false);
  createEffect(on(() => [props.page, props.mode, props.active], () => setMenuOpen(false)));
  let current: HTMLHeadingElement | undefined;
  const label = () => i18n.t(props.page === 'center' ? 'uiCopy.plugin.centerTitle'
    : props.page === 'history' ? 'uiCopy.plugin.creation.drafts' : 'uiCopy.plugin.creation.studio');
  const navigate = async (destination: PluginPageDestination) => {
    if (pending()) return;
    setPending(true);
    try {
      if (await props.onNavigate(destination) && destination !== 'workspace') current?.focus({ preventScroll: true });
    } finally { setPending(false); }
  };
  return <nav class="plugin-page-navigation" data-plugin-page-navigation aria-label={i18n.t('uiCopy.plugin.centerTitle')} aria-busy={pending()}>
    <Button variant="ghost" size="sm" class="plugin-workspace-return" data-plugin-workspace-return
      aria-label={i18n.t(props.mode === 'workbench' ? 'uiCopy.plugin.backToWorkbench' : 'uiCopy.plugin.backToActivity')}
      aria-disabled={pending()} onClick={() => void navigate('workspace')}>
      <ArrowLeft class="h-3.5 w-3.5" aria-hidden="true" />
      <span>{i18n.t(props.mode === 'workbench' ? 'uiCopy.shell.workbenchMode' : 'uiCopy.shell.activityMode')}</span>
    </Button>
    <span class="plugin-navigation-divider" aria-hidden="true" />
    <Show when={props.page !== 'center'}>
      <div class="plugin-navigation-ancestors">
        <Button variant="ghost" size="sm" aria-disabled={pending()} aria-label={i18n.t('uiCopy.plugin.backToCenter')}
          onClick={() => void navigate('center')}>{i18n.t('uiCopy.plugin.centerTitle')}</Button>
        <ChevronRight class="h-3 w-3 shrink-0" aria-hidden="true" />
        <Show when={props.page === 'creation'}>
          <Button variant="ghost" size="sm" aria-disabled={pending()} aria-label={i18n.t('uiCopy.plugin.creation.backToHistory')}
            onClick={() => void navigate('history')}>{i18n.t('uiCopy.plugin.creation.drafts')}</Button>
          <ChevronRight class="h-3 w-3 shrink-0" aria-hidden="true" />
        </Show>
      </div>
      <div class="plugin-navigation-overflow">
        <Dropdown open={menuOpen() && props.active !== false} onOpenChange={setMenuOpen} disabled={pending()}
          triggerAriaLabel={i18n.t('common.actions.more')} triggerClass="plugin-navigation-overflow-trigger"
          trigger={<MoreHorizontal class="h-4 w-4" aria-hidden="true" />}
          items={[{ id: 'center', label: i18n.t('uiCopy.plugin.centerTitle') },
            ...(props.page === 'creation' ? [{ id: 'history', label: i18n.t('uiCopy.plugin.creation.drafts') }] : [])]}
          onSelect={id => void navigate(id as 'center' | 'history')} />
        <ChevronRight class="h-3 w-3 shrink-0" aria-hidden="true" />
      </div>
    </Show>
    <h1 ref={current} tabindex={-1} aria-current="page" title={label()}>{label()}</h1>
  </nav>;
}
