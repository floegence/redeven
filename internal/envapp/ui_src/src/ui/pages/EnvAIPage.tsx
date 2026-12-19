import { FlowerContextSource, registerFlowerPageReader } from '../flower/FlowerContextSource';
import { createFlowerServiceLink } from '../flower/flowerServiceLink';
import { useProtocol } from '@floegence/floe-webapp-protocol';
import { useDownloadManager } from '../downloads/DownloadContext';
import { FlowerTaskFilePreviewContent } from '../flower/FlowerTaskFilePreviewContent';
import { hasThemeImport, receiveThemeImport } from '../flower/themeImportDelivery';
import { themeStudioLabel } from '../../../../../settings_ui/src/themeStudioLocale';
import { Show, Suspense, lazy, createMemo, onCleanup, type JSX } from 'solid-js';
import { useNotification } from '@floegence/floe-webapp-core';

import { useEnvFilesystemPicker } from '../services/filesystemPicker';
import { FlowerContextSnapshotPreview } from '../widgets/FlowerContextPreviewWindow';
import { FlowerSurface } from '../../../../../flower_ui/src';
import type {
  FlowerCompanionPresenceProjection,
  FlowerEmbeddedConversation,
  FlowerComposerDraftCoordinator,
  FlowerSurfaceProps,
  FlowerSurfaceNotification,
  FlowerThreadFocusRequest,
  FlowerThreadSwitcherCopy,
  FlowerPageContextSnapshot,
} from '../../../../../flower_ui/src';
import {
  createLocalizedFlowerSurfaceCopy,
  type FlowerSurfaceTranslator,
} from '../../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { useRedevenRpc } from '../protocol/redeven_v1';
import { createEnvLocalFlowerSurfaceAdapter } from '../flower/envLocalFlowerSurfaceAdapter';
import { createAIReadinessController } from '../flower/aiReadiness';
import { AIReadinessBoundary } from '../flower/AIReadinessBoundary';
import { useI18n, type EnvAppTranslationKey, type I18nHelpers } from '../i18n';
import { useTerminalSessionCatalog } from '../services/terminalSessionCatalog';
import { useEnvContext } from './EnvContext';
import { readDesktopSessionContextSnapshot, retryDesktopModels } from '../services/desktopSessionContext';
import { openConnectionCenter, openFlowerSettings } from '../services/desktopShellBridge';
import '../flower-feature.css';
import { REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS, REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_PROPS } from '../workbench/surface/workbenchTextSelectionSurface';
import { createUIPresentationEventRecorder } from '../services/uiPresentationTransactions';
import { readUIStorageItem, writeUIStorageItem } from '../services/uiStorage';
import type { EnvSurfaceId } from '../envViewMode';

const threadListPreferenceStorage = { getItem: readUIStorageItem, setItem: writeUIStorageItem };

function trim(value: unknown): string {
  return String(value ?? '').trim();
}

function createEnvFlowerSurfaceCopy(i18n: I18nHelpers, locale: string) {
  const translator: FlowerSurfaceTranslator = {
    locale,
    t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params),
  };
  return createLocalizedFlowerSurfaceCopy(translator);
}

export type EnvAIPageProps = Readonly<{
  draftCoordinator: FlowerComposerDraftCoordinator;
  /** Inspect an existing conversation without granting mutation authority. */
  readOnly?: boolean;
  fileNavigation?: Parameters<typeof createEnvLocalFlowerSurfaceAdapter>[0]['fileNavigation'];
  embeddedConversation?: FlowerEmbeddedConversation;
  prepareTurnRoute?: (requestID: string, modelID?: string) => Promise<string>;
  prepareInitialThread?: Parameters<typeof createEnvLocalFlowerSurfaceAdapter>[0]['prepareInitialThread'];
  projectID?: string;
  openProjectTerminal?: (sessionID: string) => Promise<void>;
  captureNewConversationContext?: () => FlowerPageContextSnapshot | undefined;
  presentation?: 'full' | 'companion';
  engaged?: boolean;
  transcriptVisible?: boolean;
  companionPresenceOwner?: boolean;
  companionOpen?: boolean;
  companionRegionID?: string;
  companionSummary?: FlowerSurfaceProps['companionSummary'];
  companionActionLabel?: string;
  focusRequestScope?: 'workbench' | 'activity';
  focusThreadRequest?: FlowerThreadFocusRequest | null;
  focusComposerRequest?: number;
  mobileThreadsOpen?: boolean;
  onMobileThreadsOpenChange?: (open: boolean) => void;
  onFocusThreadRequestConsumed?: (requestID: string) => void;
  onCompanionOpenRequest?: (threadID?: string) => void;
  onOpenPluginCreation?: FlowerSurfaceProps['onOpenPluginCreation'];
  companionCopy?: Omit<FlowerThreadSwitcherCopy, 'threadList'>;
  headerTrailingActions?: JSX.Element;
  onPresenceChange?: (presence: FlowerCompanionPresenceProjection) => void;
  onIslandRows?: FlowerSurfaceProps['onIslandRows'];
  registerIslandActions?: FlowerSurfaceProps['registerIslandActions'];
  islandOverlay?: boolean;
  settingsReturnSurfaceId?: EnvSurfaceId;
  class?: string;
}>;

const ThreadTerminals = lazy(() => import('../widgets/ThreadTerminals').then(m=>({default:m.ThreadTerminals})));

export function EnvAIPage(props: EnvAIPageProps) {
  const env = useEnvContext();
  const terminals = useTerminalSessionCatalog();
  const rpc = useRedevenRpc();
  const protocol = useProtocol();
  const filesystemPicker = useEnvFilesystemPicker();
  const i18n = useI18n();
  const notification = useNotification();
  const downloadManager = useDownloadManager();
  const desktopSessionTargetRoute = readDesktopSessionContextSnapshot()?.target_route;
  const modelReadRevision = () => JSON.stringify([env.settingsSeq?.() ?? 0, env.resourceCacheAccess?.().generation ?? 0]);
  const scopeKey = () => env.flowerScopeKey?.() ?? trim(env.env_id());
  const accessConfirmed = () => !env.resourceCacheAccess || (env.resourceCacheAccess().phase === 'ready' && !env.resourceCacheAccess().error);
  const readinessController = env.aiReadinessController ?? createAIReadinessController();
  const surfaceCopy = createMemo(() => createEnvFlowerSurfaceCopy(i18n, i18n.locale()));
  const companionCopy = createMemo<FlowerThreadSwitcherCopy | undefined>(() => (
    props.companionCopy
      ? { ...props.companionCopy, threadList: surfaceCopy().threadList }
      : undefined
  ));
  const createAdapter = (signal: AbortSignal) => createEnvLocalFlowerSurfaceAdapter({
    signal,
    prepareTurnRoute: props.prepareTurnRoute,
    prepareInitialThread: props.prepareInitialThread,
    projectID: props.projectID,
    downloadManager,
    envPublicID: trim(env.env_id()),
    get envLabel() { return trim(env.env()?.name) || trim(env.env_id()) || i18n.t('flower.currentEnvironmentFallback'); },
    desktopSessionTargetRoute,
    rpc,
    workspaceClientIdentity: () => protocol.session?.(),
    settingsRevision: modelReadRevision,
    modelReadResource: env.flowerModelReadResource,
    isAvailable: () => {
      const state = readinessController.snapshot().state;
      return !signal.aborted && (state === 'ready' || state === 'degraded');
    },
    canManageExtensions: () => !props.readOnly && accessConfirmed() && Boolean(env.env()?.permissions?.can_admin || env.env()?.permissions?.is_owner),
    get canMutate() { return !props.readOnly && accessConfirmed() && Boolean(
      env.env()?.permissions?.can_read
      && env.env()?.permissions?.can_write
      && env.env()?.permissions?.can_execute,
    ); },
    get copy() { return {
      currentEnvironment: i18n.t('flowerChat.router.currentEnvSource'),
      usingCurrentEnvironment: i18n.t('flowerChat.router.currentEnvHandler'),
      environmentLocalSubtitle: i18n.t('flowerChat.router.envLocalSubtitle'),
      missingThreadID: i18n.t('flowerChat.router.missingThreadID'),
      enterMessageBeforeSending: i18n.t('flowerChat.router.enterMessageBeforeSending'),
      selectModelBeforeChat: i18n.t('flowerChat.router.selectModelBeforeChat'),
      failedToCreateChat: i18n.t('flowerChat.router.failedToCreateChat'),
      pluginDeleteTitle: i18n.t('uiCopy.app.creation.deleteTitle'), pluginDeleteBody: i18n.t('uiCopy.app.creation.deleteBody'), pluginDeleteConfirm: i18n.t('uiCopy.app.creation.deleteDraft'),
    }; },
    onSettingsChanged: env.bumpSettingsSeq,
    revealHostApplication: env.revealHostApplication,
    ...env.flowerWorkingDirectoryActions,
    openSharedTerminal: props.readOnly ? undefined : props.projectID ? props.openProjectTerminal
      : props.embeddedConversation?.locateTerminal ? async id => props.embeddedConversation?.locateTerminal?.(id)
      : terminals?.navigation ? async id => {
      await terminals.refresh();
      if (signal.aborted || !terminals.sessions().some(item => item.id === id)) throw new Error(i18n.t('terminalPlacement.unavailable'));
      terminals.navigation?.open({ sessionId: id, widgetId: null });
      env.setViewMode('activity', { surfaceId: 'terminal', focusSurface: true });
    } : undefined,
    openDocument: props.projectID || !env.openDocument ? undefined : target => {
      if (!signal.aborted && accessConfirmed()) env.openDocument?.(target);
    },
    openMessageFile: env.openFlowerMessageFile,
    fileNavigation: props.fileNavigation,
    openMessageURL: env.openFlowerMessageURL,
    messageLink: createFlowerServiceLink(i18n, scopeKey, () => env.resourceCacheAccess?.().generation ?? 0, () => !props.readOnly && accessConfirmed() && Boolean(env.env()?.permissions?.can_execute), signal),
    openCanonicalReferenceTarget: env.openFlowerCanonicalReferenceTarget,
    openLinkedFilePreview: env.openFlowerLinkedFilePreview,
    openLinkedDirectoryBrowser: env.openFlowerLinkedDirectoryBrowser,
    retryModelSource: retryDesktopModels,
    modelSourceRecovery: desktopSessionTargetRoute === 'remote_desktop' ? {
      describe: (status) => {
        if (status.state === 'missing_keys') {
          return i18n.t('flowerSettings.localAIProfileMissingKeys', {
            providers: status.missing_key_provider_ids.join(', '),
          });
        }
        if (status.state === 'not_configured') return i18n.t('flowerSettings.desktopModelNotConfigured');
        if (status.state === 'empty') return i18n.t('flowerSettings.desktopModelNoUsableModel');
        if (status.state === 'unsupported') return i18n.t('flowerSettings.desktopModelUnsupported');
        if (status.state === 'expired') return i18n.t('flowerSettings.desktopModelExpired');
        if (status.state === 'connecting') return i18n.t('flowerSurface.chat.handlerStillStarting');
        if (status.state === 'unbound') return i18n.t('flowerSettings.desktopModelSourceNotReady');
        if (status.state === 'error' && trim(status.diagnostic_message)) {
          return i18n.t('flowerSettings.desktopModelBindingFailedWithError', {
            message: trim(status.diagnostic_message),
          });
        }
        return i18n.t('flowerSettings.desktopModelBindingFailed');
      },
      localSettings: {
        get label() { return i18n.t('flowerSettings.desktopFlowerSettingsAction'); },
        run: async () => {
          if (!await openFlowerSettings()) {
            throw new Error(i18n.t('settings.connection.manageConnectionFailedMessage'));
          }
        },
      },
      remoteSettings: {
        get label() { return i18n.t('flowerSettings.remoteFlowerSettingsAction'); },
        run: async () => {
          env.openSettings('flower_providers', { origin: { kind: 'flower', returnSurfaceId: props.settingsReturnSurfaceId ?? 'ai' } });
        },
      },
      runtimeSettings: {
        get label() { return i18n.t('settings.runtimeTitle'); },
        run: async () => {
          env.openSettings('agent', { origin: { kind: 'flower', returnSurfaceId: props.settingsReturnSurfaceId ?? 'ai' } });
        },
      },
      connectionCenter: {
        get label() { return i18n.t('settings.connection.manageConnection'); },
        run: async () => {
          if (!await openConnectionCenter()) {
            throw new Error(i18n.t('settings.connection.manageConnectionFailedMessage'));
          }
        },
      },
    } : undefined,
  });

  return (<FlowerContextSource id="flower:conversation" pageID="ai" pageName="Redi" mode="overlay">
    <AIReadinessBoundary
      controller={readinessController}
      embedded={Boolean(props.embeddedConversation)}
      presentation={props.presentation}
      companionOpen={props.companionOpen}
      companionRegionID={props.companionRegionID}
      onCompanionOpenRequest={props.onCompanionOpenRequest}
      headerTrailingActions={props.headerTrailingActions}
      focusComposerRequest={props.focusComposerRequest}
      onOpenUpdate={() => env.openSettings('agent', { origin: { kind: 'flower', returnSurfaceId: props.settingsReturnSurfaceId ?? 'ai' } })}
      onOpenPermissions={() => env.openSettings('runtime', { origin: { kind: 'flower', returnSurfaceId: props.settingsReturnSurfaceId ?? 'ai' } })}
      onReviewIssues={() => env.openSettings('flower_recovery', { origin: { kind: 'flower', returnSurfaceId: props.settingsReturnSurfaceId ?? 'ai' } })}
      canReviewIssues={Boolean(env.env()?.permissions?.can_admin || env.env()?.permissions?.is_owner)}
      canRetryGeneration={Boolean(env.env()?.permissions?.can_admin || env.env()?.permissions?.is_owner)}
      focusEnabled={(props.engaged ?? true) && props.embeddedConversation?.focusEnabled !== false}
      renderContent={() => <Show keyed when={scopeKey()}>{(_scope) => {
        const lifetime = new AbortController();
        onCleanup(() => lifetime.abort());
        const adapter = createAdapter(lifetime.signal);
        return <FlowerSurface renderTaskFilePreviewContent={FlowerTaskFilePreviewContent}
          onSelectedTurnCompleted={hasThemeImport(_scope) ? (thread, turn) => {
            const available = () => scopeKey() === _scope && adapter.canMutate === true && !lifetime.signal.aborted;
            void receiveThemeImport(_scope, thread, turn, adapter, lifetime.signal, available).then(installed => {
              if (installed && available()) notification.success(themeStudioLabel(i18n.locale(), 'imported'));
            }).catch(error => { if (available()) notification.error(themeStudioLabel(i18n.locale(), 'failed'), String(error)); });
          } : undefined}
          threadListPreferenceStorage={threadListPreferenceStorage}
          embeddedConversation={props.embeddedConversation}
          renderThreadTerminals={(threadID, active, registerStatus) => <Show when={active() && accessConfirmed() && !props.readOnly && threadID()} keyed>{id =>
            <Suspense><ThreadTerminals threadID={id} projectID={props.projectID} registerStatus={registerStatus} locate={props.embeddedConversation?.locateTerminal} open={adapter.openSharedTerminal} /></Suspense>
          }</Show>}
          captureNewConversationContext={props.captureNewConversationContext}
          registerContextReader={read => registerFlowerPageReader(read, undefined, () => String(read().thread_id ?? ''))}
          renderContextSnapshotPreview={FlowerContextSnapshotPreview}
          adapter={adapter}
          filesystemScopeKey={filesystemPicker.scopeKey}
          filesystemScrollViewportProps={filesystemPicker.scrollViewportProps}
          approvalScrollViewportProps={REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS}
          approvalReadingProps={REDEVEN_WORKBENCH_TEXT_SELECTION_SURFACE_PROPS}
          notify={(notice: FlowerSurfaceNotification) => {
            const title = trim(notice.title) || (notice.tone === 'error'
              ? i18n.t('flower.errorNotificationTitle')
              : i18n.t('flower.notificationTitle'));
            if (notice.tone === 'success') {
              notification.success(title, notice.message);
            } else if (notice.tone === 'info') {
              notification.info(title, notice.message);
            } else {
              notification.error(title, notice.message);
            }
          }}
          copy={surfaceCopy()}
          draftCoordinator={props.draftCoordinator}
          settingsRevision={modelReadRevision}
          presentation={props.presentation}
          engaged={props.engaged}
          transcriptVisible={props.transcriptVisible}
          companionPresenceOwner={props.companionPresenceOwner}
          companionOpen={props.companionOpen}
          companionRegionID={props.companionRegionID}
          companionSummary={props.companionSummary}
          companionActionLabel={props.companionActionLabel}
          companionCopy={companionCopy()}
          headerTrailingActions={props.headerTrailingActions}
          onPresenceChange={props.onPresenceChange}
          onIslandRows={props.onIslandRows}
          registerIslandActions={props.registerIslandActions}
          islandOverlay={props.islandOverlay}
          islandMessagePlaceholder={i18n.t('flowerChat.composer.typeMessagePlaceholder')}
          focusThreadRequest={props.embeddedConversation ? null : props.focusRequestScope === 'activity' ? props.focusThreadRequest : env.aiThreadFocusRequest()}
          focusComposerRequest={props.focusComposerRequest}
          mobileThreadsOpen={props.mobileThreadsOpen}
          onMobileThreadsOpenChange={props.onMobileThreadsOpenChange}
          onFocusThreadRequestConsumed={props.focusRequestScope === 'activity'
            ? props.onFocusThreadRequestConsumed
            : env.consumeAIThreadFocusRequest}
          onCompanionOpenRequest={props.onCompanionOpenRequest}
          onOpenPluginCreation={props.onOpenPluginCreation}
          onThreadSelectionEvent={createUIPresentationEventRecorder({
            surface: 'flower',
            source: (event) => event.metadata?.source ?? 'thread-list',
          })}
          class={`h-full min-h-0 ${props.class ?? ''}`}
        />;
      }}</Show>}
    />
  </FlowerContextSource>);
}
