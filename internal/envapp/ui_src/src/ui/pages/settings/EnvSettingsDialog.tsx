import type { TessivenOpenRequest } from '../../../../../../tessiven_ui/src/navigation';
import { SettingsResourceHeaderContext, type SettingsResourceHeaderContent } from './SettingsResources';
import { Button } from '@floegence/floe-webapp-core/ui';
import { X } from '@floegence/floe-webapp-core/icons';
import { ENV_APP_FLOATING_LAYER } from '../../utils/envAppLayers';
import { For, Show, Suspense, createMemo, createResource, createSignal, onCleanup, lazy, type JSX } from 'solid-js';
import type { FloeShellThemeMode, ThemeType } from '@floegence/floe-webapp-core';
import { SettingsDialog } from '../../../../../../settings_ui/src/SettingsDialog';
import { flowerSettingsPage, settingsExtensionTab, settingsPanelOwner, settingsProviderFocus, settingsTargetSupported, type createSettingsSession } from '../../../../../../settings_ui/src/settingsSession';
import type { SettingsPanelRegistration } from '../../../../../../settings_ui/src/SettingsPanelHost';
import { UIFirstKeepAlivePanel } from '../../primitives/UIFirstKeepAlivePanel';
import { EnvSettingsPage } from '../EnvSettingsPage';
import { useEnvContext, type EnvSettingsSection } from '../EnvContext';
import { useEnvSettingsPage } from './EnvSettingsPageContext';
import { AppSettingsPanel, type AppSettingsOwner } from '../../apps/AppSettingsPanel';
import { AppearanceSettings } from './AppearanceSettings';
import { BrowserDisplaySettings } from './BrowserDisplaySettings';
import { ConversationDefaultsSettings } from './ConversationDefaultsSettings';
import { FlowerSettingsNotice } from '../../../../../../flower_ui/src/settings/FlowerSettingsPrimitives';
import { StorageSettings } from './StorageSettings';
import { AIReadinessSettingsSection } from './AIReadinessSettingsSection';
import { createAIReadinessController } from '../../flower/aiReadiness';
import { useI18n, type EnvAppTranslationKey } from '../../i18n';
import { createLocalizedFlowerSurfaceCopy } from '../../../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { FlowerSettingsPanel } from '../../../../../../flower_ui/src/settings/FlowerSettingsPanel';
import { FlowerComputerUseSettings } from '../../../../../../flower_ui/src/settings/FlowerComputerUseSettings';
import { FlowerComputerConnections } from '../../../../../../flower_ui/src/FlowerComputerConnections';
import { FlowerExtensionsSurface } from '../../../../../../flower_ui/src/extensions/FlowerExtensionsSurface';
const ContainerSettingsPanel = lazy(() => import('./ContainerSettingsPanel').then(m => ({ default: m.ContainerSettingsPanel })));
const TerminalSettingsPanel = lazy(() => import('./TerminalSettingsPanel').then(m => ({ default: m.TerminalSettingsPanel })));
const Services = lazy(() => import('../EnvPortForwardsPage').then(m => ({ default: m.EnvPortForwardsPage })));
const Applications = lazy(() => import('../EnvHostApplicationsPage').then(m => ({ default: m.EnvHostApplicationsPage })));

export function EnvSettingsDialog(props: {
  session: ReturnType<typeof createSettingsSession>;
  panels: readonly SettingsPanelRegistration[];
  pluginSettings?: AppSettingsOwner;
  onOpenPluginCenter: () => void;
  onOpenDocs: () => void;
  onOpenAutomation: () => void;
  onOpenServiceCanvas: (request?: TessivenOpenRequest) => void;
  onThemeSourceChange: (value: ThemeType) => boolean | Promise<boolean>;
  onShellThemeChange: (mode: FloeShellThemeMode, preset: string) => boolean | Promise<boolean>;
}) {
  const env = useEnvContext();
  const i18n = useI18n();
  const [header, setHeader] = createSignal<JSX.Element>(null);
  const [contributedHeader, setResourceHeader] = createSignal<SettingsResourceHeaderContent | null>(null);
  const publishResourceHeader = (content: SettingsResourceHeaderContent) => {
    setResourceHeader(() => content);
    return () => setResourceHeader(previous => previous === content ? null : previous);
  };
  const target = props.session.target;
  const presented = createMemo(() => props.session.present() && !!target());
  const returnToCategory = () => {
    const current = target();
    if (!props.session.present() || !current) return;
    if (resourceHeader()?.onRoot) resourceHeader()!.onRoot!();
    else if (current.resource) props.session.open({ section: current.section });
  };
  // IMPORTANT: Keep derived target ownership here. Inline conditional prop
  // getters can allocate reactive computations when controls read on events.
  const terminalResource = createMemo(() => target()?.section === 'terminal' ? target()?.resource : undefined);
  const containerResource = createMemo(() => target()?.section === 'containers' ? target()?.resource : undefined);
  const pluginResource = createMemo(() => target()?.section === 'apps' ? target()?.resource : undefined);
  const supported = () => !target() || settingsTargetSupported(target()!) && !(target()?.section === 'connection' && target()?.resource);
  const scope = () => JSON.stringify([env.flowerScopeKey?.() ?? env.env_id()]);
  const copy = createMemo(() => createLocalizedFlowerSurfaceCopy({ locale: i18n.locale(), t: (key, values) => i18n.t(key as EnvAppTranslationKey, values), tn: (key, count, values) => i18n.tn(key as EnvAppTranslationKey, count, values) }));
  const hosted = (section: string) => [...props.panels].reverse().find(panel => target()?.section === section && panel.target.section === section && panel.target.resource === target()?.resource);
  const resourceHeader = createMemo(() => props.session.present() ? hosted(target()?.section ?? '')?.header?.() ?? contributedHeader() : null);
  const panel = (section: EnvSettingsSection, fallback: () => JSX.Element) => () => <>
    <UIFirstKeepAlivePanel active={!hosted(section) && !target()?.resource} render={fallback} class="h-full min-h-0" />
    <Show when={!hosted(section) && target()?.resource}><p role="alert">{i18n.t('settings.targetUnavailable')}</p></Show>
    <For each={props.panels.filter(entry => entry.target.section === section)}>{entry => <Show when={props.session.present() && hosted(section) === entry}>{entry.render()}</Show>}</For>
  </>;
  const RuntimeFlower = (kind: 'ai' | 'extensions' | 'browser') => {
    const ctx = useEnvSettingsPage();
    const lifetime = new AbortController();
    onCleanup(() => lifetime.abort());
    const [adapter, { refetch: reloadAdapter }] = createResource(() => env.createSettingsFlowerAdapter?.({ signal: lifetime.signal, isAvailable: () => ctx.protocol.status() === 'connected' && (!ctx.env.resourceCacheAccess || ctx.env.resourceCacheAccess().phase === 'ready') }));
    // Controls read these predicates during events and after awaits. Keep the
    // conditions out of JSX prop getters to avoid creating unowned computations.
    const active = () => props.session.present() && settingsPanelOwner(target()?.section) === kind && (kind === 'browser' || supported());
    const defaultsActive = () => props.session.present() && target()?.section === 'ai';
    const canEditDefaults = () => {
      if (!ctx.canInteract()) return false;
      const permissions = env.env()?.permissions;
      return !!permissions?.can_read && !!permissions?.can_write && !!permissions?.can_execute;
    };
    const canEditBrowser = () => ctx.canAdmin() && ctx.canInteract();
    const browserRoot = () => !target()?.resource && !hosted('browser');
    const connectionsOpen = () => active() && !target()?.resource;
    const providerFocus = () => target()?.section === 'flower_providers' ? settingsProviderFocus(target()?.resource, props.session.revision()) : undefined;
    return <Show when={!adapter.error} fallback={<FlowerSettingsNotice message={copy().settings.read.failed} retryLabel={copy().settings.read.retry} onRetry={() => void reloadAdapter()} />}><Show when={adapter()} fallback={<p role="status">{copy().chat.loadingSettings}</p>}>{owner => kind === 'ai'
      ? <FlowerSettingsPanel page={flowerSettingsPage(target()?.section)} active={active()} adapter={owner()} copy={copy()} canEdit={ctx.canAdmin()} revision={env.settingsSeq()} onChanged={env.bumpSettingsSeq} providerFocusRequest={providerFocus()}
          personalDefaults={(snapshot, accept, reload) => <ConversationDefaultsSettings adapter={owner()} snapshot={snapshot()} copy={copy()} canEdit={canEditDefaults()} active={defaultsActive()} scope={scope()} generation={env.resourceCacheAccess?.().generation ?? 0} reload={reload} onSaved={saved => { accept(saved); env.bumpSettingsSeq(); }} />} />
      : kind === 'extensions' ? <Show when={owner().extensions}>{extensions => <FlowerExtensionsSurface presentation="embedded" initialSection={settingsExtensionTab(target())} active={active()} adapter={extensions()} i18n={copy().extensions} />}</Show>
      : <div class="redeven-settings-stack"><FlowerComputerUseSettings adapter={owner()} copy={copy()} canEdit={canEditBrowser()} active={active()} root={browserRoot()} revision={env.settingsSeq()} onChanged={env.bumpSettingsSeq} unavailable={i18n.t('settings.targetUnavailable')}>
          {panel('browser', () => <div class="redeven-settings-stack"><BrowserDisplaySettings /><FlowerComputerConnections embedded open={connectionsOpen()} threadID="" adapter={owner()} copy={copy().computer}
            onOpenFlower={() => { props.session.close(); env.openSurface('ai', { focus: true, openStrategy: 'focus_latest_or_create' }); }}
            onOpenChange={open => { if (!open) props.session.close(); }} /></div>)()}
        </FlowerComputerUseSettings></div>
    }</Show></Show>;
  };
  const Recovery = () => {
    const ctx = useEnvSettingsPage();
    const controller = env.aiReadinessController ?? createAIReadinessController();
    const settings = () => ctx.settings.error ? null : ctx.settings();
    const canAdmin = createMemo(() => ctx.canAdmin() && ctx.canInteract() && props.session.present() && target()?.section === 'flower_recovery');
    return <div>
      <AIReadinessSettingsSection controller={controller} canAdmin={canAdmin()} endpointID={env.env_id()} namespacePublicID={env.env()?.namespace_public_id ?? ''} modelID={settings()?.ai?.current_model_id ?? ''} modelOptions={(settings()?.ai?.providers ?? []).flatMap(provider => (provider.models ?? []).map(model => ({ id: `${provider.id}/${model.model_name}`, label: `${provider.name} · ${model.model_name}` })))} permissionType={settings()?.ai?.permission_type ?? 'approval_required'} workingDir={settings()?.runtime?.agent_home_dir ?? ''} />
    </div>;
  };
  const panels: Partial<Record<EnvSettingsSection, () => JSX.Element>> = {
    appearance: () => <AppearanceSettings onThemeSourceChange={props.onThemeSourceChange} onShellThemeChange={props.onShellThemeChange} onOpenDesignThread={thread => { props.session.close(); env.openFlowerConversation(thread); }} />,
    storage: () => {
      const ctx = useEnvSettingsPage();
      // Async inventory reads and tooltip handlers also consult these predicates.
      // Own their reactive computations here, before leaving the render scope.
      const active = createMemo(() => props.session.present() && target()?.section === 'storage');
      const unavailable = createMemo(() => {
        if (ctx.protocol.status() !== 'connected') return 'disconnected';
        if (ctx.settings.error) return 'failed';
        if (!ctx.canInteract()) return 'loading';
      });
      const canClean = createMemo(() => {
        const permissions = env.env()?.permissions;
        return ctx.canInteract() && !!permissions?.can_read && !!permissions?.can_write && !!permissions?.can_execute;
      });
      return <StorageSettings canClean={canClean()} canAdmin={ctx.canAdmin()} unavailable={unavailable()}
        active={active()} scope={scope()} onManage={destination => {
        if (!ctx.canAdmin() || !ctx.canInteract() || !active()) return;
        if (destination.kind === 'settings') { props.session.open({ section: destination.section }); return; }
        if (destination.kind === 'apps') { props.onOpenPluginCenter(); return; }
        props.session.close();
        if (destination.kind === 'thread') {
          if (destination.tessivenCanvasID) props.onOpenServiceCanvas({ canvasID: destination.tessivenCanvasID, threadID: destination.threadID, nonce: Date.now() });
          else env.openFlowerConversation(destination.threadID);
        }
        else if (destination.kind === 'docs') props.onOpenDocs();
        else if (destination.kind === 'automation') props.onOpenAutomation();
        else if (destination.kind === 'canvas') props.onOpenServiceCanvas();
        else if (destination.kind === 'surface') env.openSurface(destination.surface);
        else if (destination.kind === 'files') env.openFileBrowserAtPath(destination.path);
        else env.setViewMode('workbench');
      }} />;
    }, flower_recovery: Recovery, terminal: () => <Suspense><TerminalSettingsPanel resource={terminalResource()} openDesignThread={thread => { props.session.close(); env.openFlowerConversation(thread); }} /></Suspense>,
    ai: () => <Show keyed when={env.env()?.permissions?.can_read && (!env.resourceCacheAccess || env.resourceCacheAccess().phase === 'ready') && String(env.resourceCacheAccess?.().generation ?? 0)}
      fallback={<p role="status">{i18n.t('settings.targetUnavailable')}</p>}>{_generation => RuntimeFlower('ai')}</Show>,
    browser: () => RuntimeFlower('browser'), extensions: () => RuntimeFlower('extensions'),
    apps: () => <AppSettingsPanel resource={pluginResource()} installed={props.pluginSettings} />,
    containers: () => <Suspense><ContainerSettingsPanel resource={containerResource()} /></Suspense>,
    services: () => <Suspense><Services settingsOnly /></Suspense>,
    applications: () => <Suspense><Applications settingsOnly /></Suspense>,
  };
  // IMPORTANT: Outside clicks use Floe's modal stack and the same retained close
  // path as X/Escape. Closing must neither save drafts nor activate background UI.
  return <SettingsDialog section={target()?.section} closeOnBackdropClick globalZIndex={ENV_APP_FLOATING_LAYER.productModal} open={target() !== null} present={props.session.present()} title={i18n.t('settings.runtimeTitle')} closeLabel={i18n.t('common.actions.close')}
    header={<div data-floe-dialog-header class="redeven-env-settings-dialog-header">
      <div class="redeven-env-settings-dialog-header-main">{header()}</div>
      <Button variant="ghost" size="icon" class="redeven-env-settings-dialog-close shrink-0" aria-label={i18n.t('common.actions.close')} onClick={() => props.session.close()}><X class="h-4 w-4" /></Button>
    </div>}
    onClose={() => props.session.close()} onPresenceChange={props.session.setPresent}>
    {/* IMPORTANT: An invalid deep link is presentation state, not an owner change.
        Keep the scope-owned forms alive so returning never discards drafts. */}
    <div class="h-full min-h-0" hidden={!supported()} inert={!supported()}>
      {/* IMPORTANT: Keep the header origin fixed at every depth. Breadcrumbs
          and selectors own navigation; never insert a leading Back button. */}
      <SettingsResourceHeaderContext.Provider value={publishResourceHeader}><Show when={scope()} keyed>{(_scope) => <EnvSettingsPage present={presented()} resourcePath={resourceHeader()?.path} onCategoryParent={returnToCategory} resourceHeader={resourceHeader()?.actions} panels={panels} initialSection={(target()?.section ?? 'appearance') as EnvSettingsSection} onNavigate={section => { if (props.session.present() && target()) props.session.open({ section }); }} onHeaderChange={content => setHeader(() => content)} />}</Show></SettingsResourceHeaderContext.Provider>
    </div>
    <Show when={!supported()}><p role="alert">{i18n.t('settings.targetUnavailable')}</p></Show>
  </SettingsDialog>;
}
