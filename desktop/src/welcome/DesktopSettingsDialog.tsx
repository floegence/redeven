import { For, Show, createMemo, createSignal, createEffect, onCleanup, type JSX } from 'solid-js';
import { Button, SettingsLayout } from '@floegence/floe-webapp-core/ui';
import { ChevronLeft, ChevronRight, X } from '@floegence/floe-webapp-core/icons';
import { AppWindow, Cable, MonitorCog, Network, Puzzle, ShieldCheck, Sparkles } from 'lucide-solid';
import { SettingsCategoryPicker, SettingsCategorySidebar, type CategoryItem } from '../../../internal/settings_ui/src/SettingsCategoryNavigation';
import { settingsNavigationLocale } from '../../../internal/settings_ui/src/settingsNavigationLocale';
import { SettingsDialog } from '../../../internal/settings_ui/src/SettingsDialog';
import { flowerSettingsPage, settingsPanelOwner, settingsProviderFocus, type createSettingsSession } from '../../../internal/settings_ui/src/settingsSession';
import type { SettingsPanelRegistration } from '../../../internal/settings_ui/src/SettingsPanelHost';
import { FlowerSettingsPanel } from '../../../internal/flower_ui/src/settings/FlowerSettingsPanel';
import { FlowerComputerUseSettings } from '../../../internal/flower_ui/src/settings/FlowerComputerUseSettings';
import { FlowerExtensionsSurface } from '../../../internal/flower_ui/src/extensions/FlowerExtensionsSurface';
import { FlowerComputerConnections } from '../../../internal/flower_ui/src/FlowerComputerConnections';
import type { FlowerSurfaceAdapter } from '../../../internal/flower_ui/src/contracts/flowerSurfaceContracts';
import type { DesktopI18n } from '../shared/i18n';
import { createDesktopFlowerSurfaceCopy } from './flower/desktopFlowerSurfaceCopy';

export function DesktopSettingsDialog(props: {
  onOpenFlower?: () => void;
  session: ReturnType<typeof createSettingsSession>; panels: readonly SettingsPanelRegistration[];
  i18n: DesktopI18n; createFlowerAdapter: (signal: AbortSignal) => FlowerSurfaceAdapter; flowerScope: string; available: boolean;
  appearance: () => JSX.Element; connections: () => JSX.Element; changed: () => void;
  settingsRevision?: number;
  runtimeFeedback?: () => JSX.Element;
}) {
  const target = props.session.target;
  const copy = createMemo(() => createDesktopFlowerSurfaceCopy(props.i18n));
  const ids = ['appearance', 'connection', 'ai', 'browser', 'extensions'] as const;
  const navigation = () => settingsNavigationLocale[props.i18n.locale];
  const items = createMemo<CategoryItem[]>(() => [
    { id: 'appearance', label: props.i18n.t('settings.interfaceTitle'), icon: MonitorCog },
    { id: 'connection', label: props.i18n.t('settings.settingsWindowTitle'), icon: Cable, keywords: [navigation().password, 'SSH', 'password'] },
    { id: 'ai', label: navigation().models, icon: Sparkles, keywords: [props.i18n.t('settings.flowerBasic'), copy().settings.composerPredictionsTitle, copy().settings.globalRules.title, 'AGENTS.md'] },
    { id: 'flower_providers', label: copy().settings.providersTitle, icon: Network },
    { id: 'flower_permissions', label: navigation().permissions, icon: ShieldCheck,
      keywords: [copy().settings.defaultPermissionTitle, ...Object.values(copy().settings.permissionTypes).map(item => item.label), 'approval', 'permissions'] },
    { id: 'browser', label: copy().computer.title, icon: AppWindow, keywords: ['Chrome', 'Chromium', 'computer use'] },
    { id: 'extensions', label: copy().extensions.t('title'), icon: Puzzle },
  ]);
  // IMPORTANT: Keep all Flower capabilities together in both navigation modes.
  const groups = createMemo(() => [
    { id: 'desktop', label: navigation().general, items: items().slice(0, 2) },
    { id: 'ai_configuration', label: 'Flower', items: items().slice(2) },
  ]);
  const unavailable = () => props.i18n.t('environmentCenter.runtimeUnavailableNow');
  const runtimeFeedback = () => props.runtimeFeedback?.() ?? <p role="alert">{unavailable()}</p>;
  const withFlowerAdapter = (render: (adapter: FlowerSurfaceAdapter) => JSX.Element) => <Show when={props.flowerScope} keyed fallback={runtimeFeedback()}>{(_scope) => {
    const lifetime = new AbortController(); onCleanup(() => lifetime.abort());
    return render(props.createFlowerAdapter(lifetime.signal));
  }}</Show>;
  const providerFocus = () => target()?.section === 'flower_providers' ? settingsProviderFocus(target()?.resource, props.session.revision()) : undefined;
  const owner = () => settingsPanelOwner(target()?.section);
  // These props are also read by event handlers outside the render owner.
  const flowerSettingsActive = () => props.session.present() && props.available && owner() === 'ai' && (!target()?.resource || !!providerFocus());
  const extensionsActive = () => props.session.present() && target()?.section === 'extensions' && !target()?.resource && props.available;
  const browserActive = () => props.session.present() && target()?.section === 'browser';
  const panels = { appearance: props.appearance, connection: props.connections,
    ai: () => withFlowerAdapter(adapter => <FlowerSettingsPanel page={flowerSettingsPage(target()?.section)} active={flowerSettingsActive()} adapter={adapter} copy={copy()} canEdit={props.available} providerFocusRequest={providerFocus()} onChanged={props.changed} />),
    extensions: () => withFlowerAdapter(adapter => <Show when={adapter.extensions}>{extensions => <FlowerExtensionsSurface presentation="embedded" active={extensionsActive()} adapter={extensions()} i18n={copy().extensions} />}</Show>),
  };
  const select = (section: string) => { if (props.session.present() && target()) props.session.open({ section: section as import('../../../internal/settings_ui/src/settingsSession').SettingsSection }); };
  // IMPORTANT: The dialog header owns category identity. Scope remains bound
  // by flowerScope and the adapter, never by a decorative environment strip.
  const label = () => items().find(item => item.id === target()?.section)?.label ?? props.i18n.t('settings.unifiedTitle');
  return <SettingsDialog section={target()?.section} open={target() !== null} present={props.session.present()} onClose={props.session.close} onPresenceChange={props.session.setPresent}
    title={props.i18n.t('settings.unifiedTitle')} closeLabel={props.i18n.t('common.close')} closeOnBackdropClick
    header={<div class="redeven-settings-dialog-heading">
      {/* IMPORTANT: Parent navigation stays in the modal header and never
          opens another environment or saves a retained connection draft. */}
      <Show when={target()?.resource}><Button variant="ghost" size="icon" class="shrink-0" data-settings-parent aria-label={props.i18n.t('common.back')} onClick={() => { const current = target(); if (props.session.present() && current?.resource) props.session.open({ section: current.section }); }}><ChevronLeft class="size-4" /></Button></Show>
      <div class="redeven-settings-dialog-breadcrumb"><span>{props.i18n.t('settings.unifiedTitle')}</span><ChevronRight aria-hidden="true" /><span>{label()}</span></div>
      <SettingsCategoryPicker class="redeven-settings-dialog-mobile" groups={groups()} locale={props.i18n.locale}
        label={props.i18n.t('settings.unifiedTitle')} value={target()?.section ?? 'appearance'} select={select}
        present={props.session.present()} detail={!!target()?.resource} />
      <Button variant="ghost" size="icon" class="redeven-settings-dialog-close" aria-label={props.i18n.t('common.close')} onClick={props.session.close}><X class="h-4 w-4" /></Button>
    </div>}>
    <div class="redeven-desktop-settings h-full min-h-0">
    <SettingsLayout class="h-full min-h-0 w-full" sidebar={<SettingsCategorySidebar
      groups={groups()} value={target()?.section ?? 'appearance'} select={select} revision={props.session.revision()}
      locale={props.i18n.locale} label={props.i18n.t('settings.unifiedTitle')}
      clear={props.i18n.t('floeControls.clear')} empty={props.i18n.t('floeControls.noResults')} />}>
      <div class="relative h-full min-h-0">
      <For each={ids}>{id => {
        const [mounted, setMounted] = createSignal(false);
        const [genericVisited, setGenericVisited] = createSignal(false);
        const registered = () => [...props.panels].reverse().find(entry => owner() === id && entry.target.section === target()?.section && entry.target.resource === target()?.resource);
        const generic = () => !registered() && (!target()?.resource || id === 'ai' && !!providerFocus()) && (id === 'appearance' || id === 'connection' || props.available);
        const connectionsOpen = () => browserActive() && generic();
        createEffect(() => { if (owner() === id) { setMounted(true); if (generic()) setGenericVisited(true); } });
        const content = (root: () => JSX.Element) => <>
          <Show when={genericVisited()}><div hidden={!generic()} inert={!generic()}>{root()}</div></Show>
          <Show when={owner() === id && !registered() && !generic()}>
            {id === 'connection' || id === 'appearance' ? <p role="alert">{props.i18n.t('environmentCenter.environmentRegistrationUnavailable')}</p> : runtimeFeedback()}
          </Show>
          <For each={props.panels.filter(entry => settingsPanelOwner(entry.target.section) === id)}>{entry => <Show when={props.session.present() && registered() === entry}>{entry.render()}</Show>}</For>
        </>;
        return <Show when={mounted()}> <div data-settings-content tabindex="-1" class="redeven-settings-dialog-page absolute inset-0 overflow-auto" hidden={owner() !== id} inert={owner() !== id}>
          {id !== 'browser' ? content(panels[id]) : <Show when={props.available} fallback={runtimeFeedback()}>{withFlowerAdapter(adapter =>
            <FlowerComputerUseSettings adapter={adapter} copy={copy()} active={browserActive()} canEdit={props.available} root={generic()} revision={props.settingsRevision} onChanged={props.changed} unavailable={unavailable()}>
              {content(() => <FlowerComputerConnections embedded open={connectionsOpen()} onOpenChange={open => { if (!open) props.session.close(); }} threadID="" adapter={adapter} copy={copy().computer} onOpenFlower={props.onOpenFlower} />)}
            </FlowerComputerUseSettings>)}</Show>}
          </div>
        </Show>;
      }}</For>
      </div>
    </SettingsLayout></div>
  </SettingsDialog>;
}
