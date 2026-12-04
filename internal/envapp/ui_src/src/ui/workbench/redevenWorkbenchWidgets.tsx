import { FlowerContextSource, registerFlowerPageReader } from '../flower/FlowerContextSource';
import type {
  WorkbenchWidgetBodyProps as RedevenWorkbenchWidgetBodyProps,
  WorkbenchWidgetDefinition,
  WorkbenchWidgetType,
} from '@floegence/floe-webapp-core/workbench';
import { DockCpu, DockFolder, DockTerminal, Package, Search } from '@floegence/floe-webapp-core/icons';
import { WORKBENCH_WIDGET_ACTIVATION_SURFACE_ATTR } from '@floegence/floe-webapp-core/ui';
import { Show, Suspense, createEffect, createMemo, createSignal, lazy, onCleanup, type JSX } from 'solid-js';
import { EnvPageLoading } from '../pages/EnvPageLoading';

import { CodespacesWorkbenchIcon } from '../icons/CodespacesIcon';
import { ContainersWorkbenchIcon } from '../icons/ContainersIcon';
import { HostApplicationsWorkbenchIcon, RemoteDesktopWorkbenchIcon, WebServicesWorkbenchIcon } from '../icons/WorkbenchSoftIcons';
import { FlowerWorkbenchIcon } from '../icons/FlowerSoftAuraIcon';
import { useI18n, type I18nHelpers } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import { hasRWXPermissions } from '../pages/aiPermissions';
import { PluginSurfaceContainer } from '../plugins/PluginSurfaceContainer';
import { useEnvWorkbenchInstancesContext } from './EnvWorkbenchInstancesContext';
import { useWorkbenchPluginSurfaceContext } from './WorkbenchPluginSurfaceContext';
import { WorkbenchGitDiffWidget } from './WorkbenchGitDiffWidget';
import { WorkbenchFilePreviewWidget } from './WorkbenchFilePreviewWidget';
import { REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS } from './surface/workbenchActionSurface';
import { REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS } from './surface/workbenchTextSelectionSurface';
import {
  REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS,
  REDEVEN_WORKBENCH_WHEEL_LAYOUT_ONLY_PROPS,
} from './surface/workbenchWheelInteractive';
import { buildWorkbenchFileBrowserStateScope } from './workbenchInstanceState';

const FRONTABLE_WORKBENCH_RENDER_MODE = 'projected_surface';
const EnvCodespacesPage = lazy(() => import('../pages/EnvCodespacesPage').then((module) => ({ default: module.EnvCodespacesPage })));
const EnvContainersPage = lazy(() => import('../pages/EnvContainersPage').then((module) => ({ default: module.EnvContainersPage })));
const RemoteDesktopPanel = lazy(() => import('../pages/RemoteDesktopPanel').then(module => ({ default: module.RemoteDesktopPanel })));
const EnvHostApplicationsPage = lazy(() => import('../pages/EnvHostApplicationsPage').then((module) => ({ default: module.EnvHostApplicationsPage })));
const EnvPortForwardsPage = lazy(() => import('../pages/EnvPortForwardsPage').then((module) => ({ default: module.EnvPortForwardsPage })));
const RemoteFileBrowser = lazy(() => import('../widgets/RemoteFileBrowser').then((module) => ({ default: module.RemoteFileBrowser })));
const RuntimeMonitorPanel = lazy(() => import('../widgets/RuntimeMonitorPanel').then((module) => ({ default: module.RuntimeMonitorPanel })));
const TerminalPanel = lazy(() => import('../widgets/TerminalPanel').then((module) => ({ default: module.TerminalPanel })));

function WorkbenchBodyNotice(props: {
  title: string;
  description: string;
  eyebrow?: string;
  action?: JSX.Element;
}) {
  return (
    <div class="flex h-full min-h-0 items-center justify-center bg-[radial-gradient(circle_at_top,_color-mix(in_srgb,var(--primary)_8%,transparent),_transparent_52%)] p-4">
      <div class="redeven-workbench-body-notice-card w-full max-w-md rounded-2xl p-5">
        <Show when={props.eyebrow}>
          <div class="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/60">{props.eyebrow}</div>
        </Show>
        <div class="mt-2 text-base font-semibold text-foreground">{props.title}</div>
        <p class="mt-2 text-[length:var(--floe-type-body)] leading-[var(--floe-line-body)] text-muted-foreground">{props.description}</p>
        <Show when={props.action}>
          <div class="mt-4 flex items-center gap-2">{props.action}</div>
        </Show>
      </div>
    </div>
  );
}

function FilesWidget(props: RedevenWorkbenchWidgetBodyProps) {
  const env = useEnvContext();
  const workbench = useEnvWorkbenchInstancesContext();
  return (
    <div class="redeven-workbench-body-surface redeven-workbench-document h-full min-h-0">
      <Suspense fallback={<EnvPageLoading page="files" environment={env.env_id()} stateScope={buildWorkbenchFileBrowserStateScope(props.widgetId)} />}>
        <RemoteFileBrowser
          widgetId={props.widgetId}
          persistenceTarget="workbench"
          stateScope={buildWorkbenchFileBrowserStateScope(props.widgetId)}
          openPathRequest={workbench.fileBrowserOpenRequest(props.widgetId)}
          onOpenPathRequestHandled={workbench.consumeFileBrowserOpenRequest}
          onTitleChange={(title) => {
            workbench.updateWidgetTitle(props.widgetId, title);
          }}
          onCommittedPathChange={(path, rootId) => {
            workbench.updateFileBrowserPath(props.widgetId, path, rootId);
          }}
        />
      </Suspense>
    </div>
  );
}

function TerminalWidget(props: RedevenWorkbenchWidgetBodyProps) {
  const workbench = useEnvWorkbenchInstancesContext();
  const panelState = () => workbench.terminalPanelState(props.widgetId);
  const geometryPreferences = () => workbench.terminalGeometryPreferences(props.widgetId);

  return (
    <Suspense fallback={<EnvPageLoading page="terminal" />}>
      <TerminalPanel
        variant="workbench"
        widgetId={props.widgetId}
        terminalWidgets={workbench.terminalWidgets}
        focusTerminalWidget={workbench.focusTerminalWidget}
        moveTerminal={workbench.moveTerminal}
        openSessionRequest={workbench.terminalOpenRequest(props.widgetId)}
        onOpenSessionRequestHandled={workbench.consumeTerminalOpenRequest}
        sessionPlacementState={panelState()}
        terminalGeometryPreferences={{
          fontSize: geometryPreferences().fontSize,
          fontFamilyId: geometryPreferences().fontFamilyId,
          onFontSizeChange: (fontSize) => {
            return workbench.updateTerminalGeometryPreferences(props.widgetId, (previous) => ({
              ...previous,
              fontSize,
            }));
          },
          onFontFamilyChange: (fontFamilyId) => {
            return workbench.updateTerminalGeometryPreferences(props.widgetId, (previous) => ({
              ...previous,
              fontFamilyId,
            }));
          },
        }}
        onSessionPlacementStateChange={(next) => {
          workbench.updateTerminalPanelState(props.widgetId, () => next);
        }}
        sessionOperations={{
          createSession: (...args) => workbench.createTerminalSession(props.widgetId, ...args),
          deleteSession: (sessionId) => workbench.deleteTerminalSession(props.widgetId, sessionId),
        }}
        workbenchSelected={props.selected}
        workbenchActivationSeq={props.activation?.seq}
        onWorkbenchTerminalViewportChange={(sessionId, viewport) => {
          workbench.registerTerminalViewport(props.widgetId, sessionId, viewport);
        }}
        onWorkbenchTerminalSurfaceChange={(sessionId, surface) => {
          workbench.registerTerminalSurface(props.widgetId, sessionId, surface);
        }}
        onTitleChange={(title) => {
          workbench.updateWidgetTitle(props.widgetId, title);
        }}
      />
    </Suspense>
  );
}

function MonitorWidget() {
  return (
    <Suspense fallback={<EnvPageLoading page="monitor" />}>
      <RuntimeMonitorPanel variant="workbench" />
    </Suspense>
  );
}

function PluginWidget(props: RedevenWorkbenchWidgetBodyProps) {
  const workbench = useEnvWorkbenchInstancesContext();
  const pluginHost = useWorkbenchPluginSurfaceContext();
  const state = () => workbench.pluginSurfaceState(props.widgetId);
  registerFlowerPageReader(() => { const current = state(); return current ? { plugin_id: current.plugin_id, instance_id: current.plugin_instance_id, surface_id: current.surface_id } : undefined; });
  const inventoryKey = createMemo(() => {
    const persisted = state();
    return persisted ? `instance:${persisted.plugin_instance_id}` : null;
  });
  const currentTarget = createMemo(() => {
    const current = state();
    if (!current || !pluginHost) return null;
    return pluginHost.resolveTarget({
      pluginID: current.plugin_id,
      pluginInstanceID: current.plugin_instance_id,
      surfaceID: current.surface_id,
      displayName: current.display_name,
      expectedManagementRevision: current.expected_management_revision,
    });
  });
  return (
    <Show when={state()}>
      {(persisted) => <div
        {...REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS}
        {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS}
        {...{ [WORKBENCH_WIDGET_ACTIVATION_SURFACE_ATTR]: 'true' }}
        class="redeven-workbench-body-surface h-full min-h-0 overflow-hidden"
        data-redeven-plugin-workbench-surface>
        <Show when={pluginHost}>
          {(host) => <PluginSurfaceContainer
            coordinator={host().coordinator} confirmationQueue={host().confirmationQueue}
            refreshInventory={host().refreshInventory}
            target={{ pluginID: persisted().plugin_id, pluginInstanceID: persisted().plugin_instance_id,
              surfaceID: persisted().surface_id, displayName: persisted().display_name,
              expectedManagementRevision: persisted().expected_management_revision }}
            resolveSurface={host().resolveSurface ?? (() => ({ target: currentTarget(), generation: 0, status: currentTarget() ? 'ready' : 'unavailable',
              action: { label: 'details', run: () => host().onOpenPluginDetails(inventoryKey()!) } }))}
            visible={host().workbenchVisible() && props.lifecycle !== 'cold' && !props.filtered}
            pointerLockEnabled={props.selected === true}
            registerClose={(close) => workbench.registerPluginSurfaceClose(props.widgetId, close)}
            onActivate={() => props.requestActivate?.({ focus: false })}
            onRetirementError={host().onRetirementError}
          />}
        </Show>
      </div>}
    </Show>
  );
}

function CodespacesWidget() {
  return (
    <div
      {...REDEVEN_WORKBENCH_WHEEL_LAYOUT_ONLY_PROPS}
      class="redeven-workbench-body-surface h-full min-h-0 overflow-auto"
    >
      <Suspense fallback={<EnvPageLoading page="codespaces" />}>
        <EnvCodespacesPage />
      </Suspense>
    </div>
  );
}

function RemoteDesktopWidget() {
  return <div class="h-full min-h-0 overflow-auto" {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}><Suspense><RemoteDesktopPanel /></Suspense></div>;
}

function HostApplicationsWidget() {
  return (
    <div {...REDEVEN_WORKBENCH_WHEEL_LAYOUT_ONLY_PROPS} class="redeven-workbench-body-surface h-full min-h-0 overflow-hidden">
      <Suspense fallback={<EnvPageLoading page="applications" />}>
        <EnvHostApplicationsPage />
      </Suspense>
    </div>
  );
}

function PortsWidget() {
  return (
    <div
      {...REDEVEN_WORKBENCH_WHEEL_LAYOUT_ONLY_PROPS}
      class="redeven-workbench-body-surface h-full min-h-0 overflow-auto"
    >
      <Suspense fallback={<EnvPageLoading page="ports" />}>
        <EnvPortForwardsPage focusAddressOnActivation={false} />
      </Suspense>
    </div>
  );
}

function ContainersWidget(props: RedevenWorkbenchWidgetBodyProps) {
  return (
    <div
      {...REDEVEN_WORKBENCH_WHEEL_LAYOUT_ONLY_PROPS}
      class="redeven-workbench-body-surface h-full min-h-0 overflow-hidden"
    >
      <Suspense fallback={<EnvPageLoading page="containers" variant="workbench" stateScope={`workbench:${props.widgetId}`} />}>
        <EnvContainersPage stateScope={`workbench:${props.widgetId}`} variant="workbench" />
      </Suspense>
    </div>
  );
}

function FlowerWidget(props: RedevenWorkbenchWidgetBodyProps) {
  const env = useEnvContext();
  const i18n = useI18n();
  const available = () => env.env.state !== 'ready' || hasRWXPermissions(env.env());
  const [host, setHost] = createSignal<HTMLElement | null>(null);
  const foreground = () => Boolean(available() && !props.filtered);
  createEffect(() => {
    const target = host();
    if (!target || !foreground()) {
      env.setFlowerWorkbenchHost?.(target, false);
      return;
    }

    let canceled = false;
    const register = () => {
      if (!canceled && host() === target && foreground()) {
        env.setFlowerWorkbenchHost?.(target, true);
      }
    };
    // Projected widgets are constructed before their work layer is connected.
    // Register on the next task so EnvAppShell observes the final connected host.
    const handle = window.setTimeout(register, 0);
    onCleanup(() => {
      canceled = true;
      window.clearTimeout(handle);
    });
  });
  onCleanup(() => env.setFlowerWorkbenchHost?.(host(), false));

  return (
    <Show
      when={available()}
      fallback={(
        <WorkbenchBodyNotice
          eyebrow={i18n.t('aiChrome.flowerTitle')}
          title={i18n.t('workbench.notices.flowerRwxTitle')}
          description={i18n.t('workbench.notices.flowerRwxDescription')}
        />
      )}
    >
      <div
        ref={setHost}
        {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
        class="redeven-workbench-body-surface relative h-full min-h-0 min-w-0"
        data-flower-workbench-host
        data-flower-static-stream-ink={props.selected ? undefined : ''}
      />
    </Show>
  );
}

export const redevenWorkbenchWidgets: readonly WorkbenchWidgetDefinition[] = [
  {
    type: 'redeven.files',
    label: 'Files',
    icon: DockFolder,
    body: FilesWidget,
    defaultTitle: 'Files',
    defaultSize: { width: 1200, height: 800 },
    group: 'workspace',
    singleton: false,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
    projectedSurfaceScaleBehavior: 'compact_zoom',
  },
  {
    type: 'redeven.terminal',
    label: 'Terminal',
    icon: DockTerminal,
    body: TerminalWidget,
    defaultTitle: 'Terminal',
    defaultSize: { width: 1120, height: 780 },
    group: 'runtime',
    singleton: false,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
  },
  {
    type: 'redeven.git-diff',
    label: 'Diff',
    icon: Search,
    body: WorkbenchGitDiffWidget,
    defaultTitle: 'Diff',
    defaultSize: { width: 1080, height: 700 },
    group: 'workspace',
    singleton: false,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
  },
  {
    type: 'redeven.preview',
    label: 'Preview',
    icon: Search,
    body: WorkbenchFilePreviewWidget,
    defaultTitle: 'Preview',
    defaultSize: { width: 1080, height: 700 },
    group: 'workspace',
    singleton: false,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
    projectedSurfaceScaleBehavior: 'compact_zoom',
  },
  {
    type: 'redeven.plugin',
    label: 'Plugin',
    icon: Package,
    body: PluginWidget,
    defaultTitle: 'Plugin',
    defaultSize: { width: 1120, height: 760 },
    group: 'workspace',
    singleton: false,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
  },
  {
    type: 'redeven.monitor',
    label: 'Monitoring',
    icon: DockCpu,
    body: MonitorWidget,
    defaultTitle: 'Monitoring',
    defaultSize: { width: 1040, height: 800 },
    group: 'observability',
    singleton: true,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
    projectedSurfaceScaleBehavior: 'settle_sharp_zoom',
  },
  {
    type: 'redeven.codespaces',
    label: 'Codespaces',
    icon: CodespacesWorkbenchIcon,
    body: CodespacesWidget,
    defaultTitle: 'Codespaces',
    defaultSize: { width: 1040, height: 660 },
    group: 'workspace',
    singleton: true,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
  },
  {
    type: 'redeven.ports',
    label: 'Web Services',
    icon: WebServicesWorkbenchIcon,
    body: PortsWidget,
    defaultTitle: 'Web Services',
    defaultSize: { width: 1000, height: 620 },
    group: 'network',
    singleton: true,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
    projectedSurfaceScaleBehavior: 'settle_sharp_zoom',
  },
  {
    type: 'redeven.remote-desktop',
    label: 'Remote Desktop',
    icon: RemoteDesktopWorkbenchIcon,
    body: RemoteDesktopWidget,
    defaultTitle: 'Remote Desktop',
    defaultSize: { width: 520, height: 580 },
    group: 'runtime',
    singleton: true,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
  },
  {
    type: 'redeven.applications',
    label: 'Host Applications',
    icon: HostApplicationsWorkbenchIcon,
    body: HostApplicationsWidget,
    defaultTitle: 'Host Applications',
    defaultSize: { width: 960, height: 680 },
    group: 'runtime',
    singleton: true,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
  },
  {
    type: 'redeven.containers',
    label: 'Containers',
    icon: ContainersWorkbenchIcon,
    body: ContainersWidget,
    defaultTitle: 'Containers',
    defaultSize: { width: 1120, height: 720 },
    group: 'runtime',
    singleton: false,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
  },
  {
    type: 'redeven.ai',
    label: 'Flower',
    icon: FlowerWorkbenchIcon,
    body: FlowerWidget,
    defaultTitle: 'Flower',
    defaultSize: { width: 1200, height: 760 },
    group: 'assistant',
    singleton: true,
    renderMode: FRONTABLE_WORKBENCH_RENDER_MODE,
  },
];

function localizedWorkbenchWidgetCopy(
  type: WorkbenchWidgetType,
  t: I18nHelpers['t'],
): Pick<WorkbenchWidgetDefinition, 'label' | 'defaultTitle'> | null {
  switch (type) {
    case 'redeven.files':
      return { label: t('workbench.widgets.files.label'), defaultTitle: t('workbench.widgets.files.defaultTitle') };
    case 'redeven.terminal':
      return { label: t('workbench.widgets.terminal.label'), defaultTitle: t('workbench.widgets.terminal.defaultTitle') };
    case 'redeven.git-diff':
      return { label: t('gitDiff.title'), defaultTitle: t('gitDiff.title') };
    case 'redeven.preview':
      return { label: t('workbench.widgets.preview.label'), defaultTitle: t('workbench.widgets.preview.defaultTitle') };
    case 'redeven.plugin':
      return { label: 'Plugin', defaultTitle: 'Plugin' };
    case 'redeven.monitor':
      return { label: t('workbench.widgets.monitor.label'), defaultTitle: t('workbench.widgets.monitor.defaultTitle') };
    case 'redeven.codespaces':
      return { label: t('workbench.widgets.codespaces.label'), defaultTitle: t('workbench.widgets.codespaces.defaultTitle') };
    case 'redeven.ports':
      return { label: t('workbench.widgets.ports.label'), defaultTitle: t('workbench.widgets.ports.defaultTitle') };
    case 'redeven.remote-desktop':
      return { label: t('remoteDesktop.title'), defaultTitle: t('remoteDesktop.title') };
    case 'redeven.applications':
      return { label: t('hostApplications.title'), defaultTitle: t('hostApplications.title') };
    case 'redeven.containers':
      return { label: t('workbench.widgets.containers.label'), defaultTitle: t('workbench.widgets.containers.defaultTitle') };
    case 'redeven.ai':
      return { label: t('workbench.widgets.flower.label'), defaultTitle: t('workbench.widgets.flower.defaultTitle') };
    default:
      return null;
  }
}

export function localizedRedevenWorkbenchWidgets(t: I18nHelpers['t']): readonly WorkbenchWidgetDefinition[] {
  return redevenWorkbenchWidgets.map((definition) => ({
    ...definition,
    body: props => <FlowerContextSource id={`workbench:${props.widgetId}`} pageID={definition.type}
      pageName={props.title || localizedWorkbenchWidgetCopy(definition.type, t)?.label || definition.label} mode="workbench" selected={props.selected} enabled={!props.filtered}
      boundary={body => body.closest<HTMLElement>('[data-floe-workbench-widget-id]') ?? body}>
      <definition.body {...props} />
    </FlowerContextSource>,
    ...(localizedWorkbenchWidgetCopy(definition.type, t) ?? {}),
  }));
}

export const redevenWorkbenchFilterBarWidgetTypes: readonly WorkbenchWidgetType[] = [
  'redeven.ai',
  'redeven.files',
  'redeven.terminal',
  'redeven.monitor',
  'redeven.codespaces',
  'redeven.ports',
  'redeven.remote-desktop',
  'redeven.applications',
  'redeven.containers',
];

export const redevenWorkbenchInitialCanvasWidgetTypes: readonly WorkbenchWidgetType[] = [
  'redeven.files',
  'redeven.terminal',
  'redeven.monitor',
  'redeven.codespaces',
  'redeven.ports',
  'redeven.ai',
];
