import { Show, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { render } from 'solid-js/web';
import { FloeProvider, NotificationContainer, useNotification, useTheme } from '@floegence/floe-webapp-core';
import { Dropdown } from '@floegence/floe-webapp-core/ui';
import { Settings } from '@floegence/floe-webapp-core/icons';
import type { CapabilityView, CapabilityViewMount, PluginSurfaceContext } from '@floegence/redevplugin-ui/plugin';
import { FlowerSurface, type FlowerDraftInsertion } from '../flower_ui/src/FlowerSurface';
import { createPluginFlowerDrafts } from './drafts';
import { createPluginFlowerOutbox } from './outbox';
import { createPluginFlowerExports } from '../flower_ui/host/pluginFlowerExports';
import { MCPContentDialog } from './MCPContentDialog';
import { createLocalizedFlowerSurfaceCopy } from '../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createPluginFlowerSurfaceAdapter, type PluginFlowerConversationIdentity } from '../flower_ui/host/pluginFlowerSurfaceAdapter';
import { createPluginFlowerTransport, pluginFlowerClientProtocol } from '../flower_ui/host/pluginFlowerTransport';
import { createI18nHelpers } from '../envapp/ui_src/src/ui/i18n/createI18n';
import { loadEnvAppDictionary, type EnvAppTranslationKey } from '../envapp/ui_src/src/ui/i18n/locales';
import { matchSupportedLocale } from '../envapp/ui_src/src/ui/i18n/resolveLocale';
import { SettingsPanelContext, type SettingsPanelHost } from '../settings_ui/src/SettingsPanelHost';
import './view.css';

type MountInput = { binding_id: string; conversation_id: string; lifetime?: 'temporary'; protocol: string; preset: 'official'; appearance: 'embedded' | 'page'; history: boolean };
// The requesting plugin and the official view load separate SDK bundles.
function isDismissedReview(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'errorCode' in error && error.errorCode === 'PLUGIN_CONFIRMATION_REJECTED'
    && 'details' in error && typeof error.details === 'object' && error.details !== null && 'review' in error.details && error.details.review === 'dismissed';
}

function parseInput(raw: unknown): MountInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid Flower view binding.');
  const input = raw as Partial<MountInput>;
  if (input.protocol !== pluginFlowerClientProtocol || input.preset !== 'official' || typeof input.binding_id !== 'string' || !input.binding_id || typeof input.conversation_id !== 'string' || !input.conversation_id || !['embedded', 'page'].includes(input.appearance ?? '') || typeof input.history !== 'boolean') throw new Error('Unsupported Flower view binding.');
  return input as MountInput;
}

export async function mount(options: CapabilityViewMount): Promise<CapabilityView> {
  const input = parseInput(options.input);
  const [ended, setEnded] = createSignal(false);
  const transport = createPluginFlowerTransport(options.bridge, input.binding_id, options.signal, input.lifetime === 'temporary' ? input.conversation_id : undefined, () => setEnded(true));
  const { adapter: baseAdapter, threadID } = await createPluginFlowerSurfaceAdapter({ transport, bindingID: input.binding_id, conversationID: input.conversation_id, signal: options.signal });
  const adapter = createPluginFlowerExports(baseAdapter, options.bridge, options.signal);
  const initialContext = options.bridge.context();
  if (!initialContext) throw new Error('Plugin presentation context is unavailable.');
  const initialLocale = matchSupportedLocale(initialContext.locale.language_tag) ?? 'en-US';
  const initialDictionary = await loadEnvAppDictionary(initialLocale);
  options.signal.throwIfAborted();
  const generation = await adapter.resolveStorageGeneration!();
  const key = `${input.lifetime === 'temporary' ? input.conversation_id : input.binding_id}:${generation}`;
  const draftErrors: unknown[] = [];
  let reportDraftError = (error: unknown) => { draftErrors.push(error); };
  const draftPersistence = await createPluginFlowerDrafts(transport, options.signal, error => reportDraftError(error));
  const ownedCoordinator = draftPersistence.coordinator;
  const outbox = await createPluginFlowerOutbox(transport, options.signal);
  const stopBeforeClose = options.bridge.onBeforeClose(async () => {
    if (input.lifetime === 'temporary') return true;
    try { await outbox.flushPersistence(); }
    catch (error) { reportDraftError(error); return false; }
    return draftPersistence.flush();
  });
  const container = options.container;
  container.classList.add('redeven-plugin-flower');
  container.dataset.flowerAppearance = input.appearance;
  container.setAttribute('data-floe-surface-portal-layer', 'true');
  container.dataset.floeDialogSurfaceHost = 'true';
  let currentThread = () => threadID;
  let disposed = false;
  const disposeRender = render(() => {
    const [context, setContext] = createSignal(initialContext);
    const [locale, setLocale] = createSignal(initialLocale);
    const [dictionary, setDictionary] = createSignal(initialDictionary);
    const [settingsRevision, setSettingsRevision] = createSignal(0);
    let localeSequence = 0;
    const stopContext = options.bridge.onContext(next => {
      setContext(next);
      const nextLocale = matchSupportedLocale(next.locale.language_tag) ?? 'en-US';
      const sequence = ++localeSequence;
      void loadEnvAppDictionary(nextLocale).then(value => {
        if (!disposed && sequence === localeSequence) { setDictionary(value); setLocale(nextLocale); }
      }).catch(error => {
        if (!disposed && sequence === localeSequence) reportDraftError(error);
      });
    });
    onCleanup(stopContext);
    const i18n = createMemo(() => createI18nHelpers(locale(), dictionary(), dictionary()));
    const copy = createMemo(() => createLocalizedFlowerSurfaceCopy({ locale: locale(), t: (key, params) => i18n().t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n().tn(key as EnvAppTranslationKey, count, params) }));
    const tokens = createMemo(() => themeTokens(context()));
    function Content() {
      const theme = useTheme();
      const notifications = useNotification();
      reportDraftError = error => notifications.error(i18n().t('uiCopy.pluginFlower.title'), error instanceof Error ? error.message : String(error));
      for (const error of draftErrors.splice(0)) reportDraftError(error);
      const [configurationPending, setConfigurationPending] = createSignal(false);
      const [mcpInsertion, setMCPInsertion] = createSignal<FlowerDraftInsertion>();
      let captureDraft: (() => FlowerDraftInsertion) | undefined;
      createEffect(() => {
        theme.setTheme(context().appearance.color_scheme);
        container.lang = locale();
        container.dir = context().locale.direction;
      });
      const configure = async (area: 'models' | 'tools' | 'skills' | 'mcp' | 'permissions' | 'computer') => {
        if (configurationPending()) return;
        setConfigurationPending(true);
        try {
          let conversationID: string | undefined;
          if ((area === 'models' || area === 'permissions' || area === 'computer') && currentThread()) {
            const identity = await transport.request<PluginFlowerConversationIdentity>('read', 'thread.conversation', { thread_id: currentThread(), input: {} });
            conversationID = identity.conversation_id;
          }
          await transport.configure(area, conversationID);
          setSettingsRevision(value => value + 1);
        } catch (error) {
          if (!options.signal.aborted && !isDismissedReview(error)) {
            notifications.error(i18n().t('uiCopy.pluginFlower.title'), i18n().t('uiCopy.pluginFlower.reviewUnavailable'));
          }
        } finally { setConfigurationPending(false); }
      };
      const settingsHost: SettingsPanelHost = {
        open: target => { void configure(target.section === 'extensions' ? 'skills' : target.section === 'permission_policy' ? 'permissions' : 'models'); },
        close: () => {}, target: () => null, present: configurationPending, register: () => () => {},
      };
      const toolbar = <Dropdown trigger={<Settings class="h-4 w-4" />} triggerAriaLabel={i18n().t('uiCopy.pluginFlower.title')}
        items={(['tools', 'skills', 'mcp', 'mcpContent', 'permissions', 'computer'] as const).map(id => ({ id, label: i18n().t(`uiCopy.pluginFlower.${id}`), disabled: configurationPending() }))}
        onSelect={id => { if (id === 'mcpContent') { const insert = captureDraft?.(); if (insert) setMCPInsertion(() => insert); } else if (['tools', 'skills', 'mcp', 'permissions', 'computer'].includes(id)) void configure(id as 'tools' | 'skills' | 'mcp' | 'permissions' | 'computer'); }} />;
      return <SettingsPanelContext.Provider value={settingsHost}>
        <Show when={!ended()} fallback={<div class="m-auto p-4 text-sm text-muted-foreground" role="status" data-flower-conversation-ended>{i18n().t('uiCopy.pluginFlower.conversationEnded')}</div>}>
        <FlowerSurface restoredTransportOutbox={outbox} adapter={adapter} copy={copy()} draftCoordinator={ownedCoordinator} settingsRevision={settingsRevision}
          filesystemScopeKey={key} threadListPreferenceScope={key} presentation="full" historyNavigation={input.history} modelManagement={false}
          focusThreadRequest={{ request_id: `mount:${input.conversation_id}`, thread_id: threadID }}
          registerDraftInsertion={capture => { captureDraft = capture; }}
          registerContextReader={read => { currentThread = () => String(read().thread_id ?? ''); }}
          notify={notice => { notifications.show({ type: notice.tone, title: notice.title ?? '', message: notice.message }); }}
          headerTrailingActions={toolbar}
        />
        <Show when={mcpInsertion()}>{insert => <MCPContentDialog transport={transport} t={key => i18n().t(key as EnvAppTranslationKey)} onClose={() => setMCPInsertion(undefined)} onInsert={input => {
          insert()(input);
          setMCPInsertion(undefined);
        }} />}</Show>
        <NotificationContainer />
        </Show>
      </SettingsPanelContext.Provider>;
    }
    return <FloeProvider themeTarget={container} config={{ storage: { enabled: false }, theme: { defaultTheme: initialContext.appearance.color_scheme, tokens: { shared: tokens() } } }}><Content /></FloeProvider>;
  }, container);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    options.signal.removeEventListener('abort', dispose);
    disposeRender();
    stopBeforeClose();
    ownedCoordinator.dispose();
  };
  options.signal.addEventListener('abort', dispose, { once: true });
  if (options.signal.aborted) dispose();
  return { dispose };
}

function themeTokens(context: PluginSurfaceContext): Record<`--${string}`, string> {
  const c = context.appearance.colors;
  return { '--background': c.canvas, '--foreground': c.text, '--card': c.surface, '--card-foreground': c.text,
    '--popover': c.surface_elevated, '--popover-foreground': c.text, '--muted-foreground': c.text_muted,
    '--border': c.border, '--input': c.border, '--primary': c.accent, '--primary-foreground': c.accent_text,
    '--accent': c.surface_elevated, '--accent-foreground': c.text, '--ring': c.focus,
    '--success': c.success, '--warning': c.warning, '--error': c.danger, '--destructive': c.danger,
    '--sidebar': c.surface, '--sidebar-foreground': c.text, '--sidebar-border': c.border,
  };
}
