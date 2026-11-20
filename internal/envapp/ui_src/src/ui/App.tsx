import { FILE_PREVIEW_WINDOW } from '../../../../../desktop/src/shared/filePreviewWindowRoute';
import { themeStudioPresets, setThemeStudioEntries } from '../../../../settings_ui/src/themeStudio';
import { redevenShellPresets } from '../../../../../desktop/src/shared/appearanceFields';
import { personalValue } from './services/personalUI';
import { InterfaceTypographyProvider, desktopTypographyKey } from '../../../../settings_ui/src/interfaceTypography';
import { resolveUIStorage } from './services/uiStorage';
import { REDEVEN_BROWSER_MOBILE_QUERY } from './mobileViewportPolicy';
import { desktopShellBridgeAvailable } from './services/desktopShellBridge';
import { createActivityNavigation, activityTargetID, type ActivityNavigation } from './services/activityNavigation';
import {
  BUILT_IN_SHELL_THEME_DEFAULTS,
  CommandProvider,
  ComponentRegistryProvider,
  FileBrowserDragProvider,
  FloeConfigProvider,
  LayoutProvider,
  NotificationContainer,
  NotificationProvider,
  ThemeProvider,
  useTheme,
  WidgetRegistryProvider,
} from '@floegence/floe-webapp-core';
import { batch, createEffect, createMemo, on, onCleanup, onMount, Show } from 'solid-js';
import { CommandPalette } from '@floegence/floe-webapp-core/ui';
import { ProtocolProvider } from '@floegence/floe-webapp-protocol';
import { EnvAppShell } from './EnvAppShell';
import { redevenV1Contract } from './protocol/redeven_v1';
import { createUIStorageAdapter, isDesktopStateStorageAvailable } from './services/uiStorage';
import {
  desktopThemeBridge,
  type DesktopThemeSnapshot,
} from './services/desktopTheme';
import { installDesktopEmbeddedDragRegionSync } from './services/desktopEmbeddedDragRegions';
import { installDesktopWindowChromeDocumentSync } from './services/desktopWindowChrome';
import { resolveEnvAppStorageBinding } from './services/uiPersistence';
import { requestWorkbenchRenderTransaction } from './workbench/workbenchRenderBoundary';
import { I18nProvider, useI18n, type I18nHelpers } from './i18n';
import { EnvAppFloatingWindowStackProvider } from './context/EnvAppFloatingWindowStackContext';
import { ENV_APP_FLOATING_LAYER } from './utils/envAppLayers';
import { ENV_TESSIVEN_ACTIVITY_ID, ENV_TESSIVEN_STANDALONE_WINDOW } from './envViewMode';

function isStandaloneTessivenWindow(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.get('surface') === ENV_TESSIVEN_ACTIVITY_ID
    && params.get('window') === ENV_TESSIVEN_STANDALONE_WINDOW;
}

function readSessionStorage(key: string): string {
  try {
    const v = sessionStorage.getItem(key);
    return v ? v.trim() : '';
  } catch {
    return '';
  }
}

installDesktopWindowChromeDocumentSync();

const envID = readSessionStorage('redeven_env_public_id');
const persistenceBinding = resolveEnvAppStorageBinding({
  // Match navigation's stable local identity before the runtime request resolves.
  envID: envID || 'env_local',
  desktopStateStorageAvailable: isDesktopStateStorageAvailable(),
});

function buildFloeConfig(t: I18nHelpers['t'], navigation: ActivityNavigation) {
  const storage = createUIStorageAdapter();
  const themeKeys = new Set(['theme','theme-shell-preset'].map(key => `${persistenceBinding.namespace}-${key}`));

  return {
    storage: {
      namespace: persistenceBinding.namespace,
      adapter: {...storage, getItem:(key:string) => themeKeys.has(key) ? null : storage.getItem(key), setItem:(key:string,value:string) => { if (!themeKeys.has(key)) storage.setItem(key,value); }},
    },
    layout: { mobileQuery: desktopShellBridgeAvailable() ? 'not all' : REDEVEN_BROWSER_MOBILE_QUERY, sidebar: { persistActiveTab: false, defaultActiveTab: activityTargetID(navigation.initial) } },
    theme: {
      storageKey: 'theme',
      shellPresetStorageKey: 'theme-shell-preset',
      defaultTheme: 'system',
      shellPresets: redevenShellPresets,
      additionalShellPresets: themeStudioPresets,
      defaultShellPreset: BUILT_IN_SHELL_THEME_DEFAULTS,
      defaultSurfaceStyle: 'soft-neumorphic',
    },
    // Users frequently type in Terminal/Editor; command palette should always be available (Cmd/Ctrl+K).
    commands: { ignoreWhenTyping: false },
    accessibility: {
      mainContentId: 'redeven-env-main',
      skipLinkLabel: t('shell.accessibility.skipLinkLabel'),
      topBarLabel: t('shell.accessibility.topBarLabel'),
      primaryNavigationLabel: t('shell.accessibility.primaryNavigationLabel'),
      mobileNavigationLabel: t('shell.accessibility.mobileNavigationLabel'),
      sidebarLabel: t('shell.accessibility.sidebarLabel'),
      mainLabel: t('shell.accessibility.mainLabel'),
    },
    strings: {
      topBar: {
        searchPlaceholder: t('shell.framework.searchCommands'),
      },
      commandPalette: {
        placeholder: t('shell.framework.searchCommands'),
        empty: t('shell.framework.noMatchingCommands'),
        esc: t('shell.framework.escape'),
      },
      confirmDialog: {
        cancel: t('shell.framework.cancel'),
        confirm: t('shell.framework.confirm'),
      },
    },
  } as const;
}

function desktopThemeSnapshotKey(snapshot: DesktopThemeSnapshot): string {
  return [
    snapshot.source,
    snapshot.resolvedTheme,
    snapshot.shellThemes.light,
    snapshot.shellThemes.dark,
    snapshot.activeShellTheme,
    snapshot.window.backgroundColor,
    snapshot.window.symbolColor,
  ].join(':');
}

export function DesktopThemeSync() {
  const theme = useTheme();
  const shellTheme = desktopThemeBridge();
  if (!shellTheme) createEffect(on(() => personalValue('shell'), next => batch(() => {
    requestWorkbenchRenderTransaction('theme');
    setThemeStudioEntries(next.library);
    theme.setShellPreset(next.light);
    theme.setShellPreset(next.dark);
    theme.setTheme(next.source);
  })));

  if (shellTheme) {
    let clearThemeSwitchingFrame: number | null = null;
    let removeThemeSwitchingFrame: number | null = null;
    let lastThemeSnapshotKey = desktopThemeSnapshotKey(shellTheme.getSnapshot());

    const requestFrame = (callback: FrameRequestCallback): number => {
      if (typeof window.requestAnimationFrame === 'function') {
        return window.requestAnimationFrame(callback);
      }
      return window.setTimeout(() => callback(window.performance?.now() ?? Date.now()), 16);
    };

    const cancelFrame = (handle: number) => {
      if (typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(handle);
        return;
      }
      window.clearTimeout(handle);
    };

    const setThemeSwitching = (active: boolean) => {
      if (active) {
        document.documentElement.dataset.redevenThemeSwitching = 'true';
        return;
      }
      delete document.documentElement.dataset.redevenThemeSwitching;
    };

    const clearThemeSwitching = () => {
      if (clearThemeSwitchingFrame !== null) {
        cancelFrame(clearThemeSwitchingFrame);
        clearThemeSwitchingFrame = null;
      }
      if (removeThemeSwitchingFrame !== null) {
        cancelFrame(removeThemeSwitchingFrame);
        removeThemeSwitchingFrame = null;
      }
      setThemeSwitching(false);
    };

    const markThemeSwitching = () => {
      requestWorkbenchRenderTransaction('theme');
      setThemeSwitching(true);
      if (clearThemeSwitchingFrame !== null) {
        cancelFrame(clearThemeSwitchingFrame);
        clearThemeSwitchingFrame = null;
      }
      if (removeThemeSwitchingFrame !== null) {
        cancelFrame(removeThemeSwitchingFrame);
        removeThemeSwitchingFrame = null;
      }
      clearThemeSwitchingFrame = requestFrame(() => {
        clearThemeSwitchingFrame = null;
        removeThemeSwitchingFrame = requestFrame(() => {
          removeThemeSwitchingFrame = null;
          setThemeSwitching(false);
        });
      });
    };

    const applyShellTheme = (next: DesktopThemeSnapshot) => batch(() => {
      setThemeStudioEntries(next.shellThemes.custom ?? []);
      theme.setShellPreset(next.shellThemes.light);
      theme.setShellPreset(next.shellThemes.dark);
      theme.setTheme(next.source);
      const nextThemeSnapshotKey = desktopThemeSnapshotKey(next);
      if (nextThemeSnapshotKey !== lastThemeSnapshotKey) {
        lastThemeSnapshotKey = nextThemeSnapshotKey;
        markThemeSwitching();
      }
    });
    applyShellTheme(shellTheme.getSnapshot());
    const unsubscribe = shellTheme.subscribe(applyShellTheme);
    onCleanup(() => {
      unsubscribe();
      clearThemeSwitching();
    });
  }

  return null;
}

function EnvAppProviders(props: { standaloneTessiven: boolean; standaloneFilePreview: boolean }) {
  const i18n = useI18n();
  const navigation = createActivityNavigation({ envID });
  const floeConfig = createMemo(() => buildFloeConfig(i18n.t, navigation));

  return (
    <InterfaceTypographyProvider storage={resolveUIStorage()} storageKey={isDesktopStateStorageAvailable() ? desktopTypographyKey : `${persistenceBinding.namespace}-interface-typography`}><FloeConfigProvider config={floeConfig()}>
      <ThemeProvider>
        <>
          <DesktopThemeSync />
          <ProtocolProvider contract={redevenV1Contract}>
            <FileBrowserDragProvider>
              <NotificationProvider>
                <ComponentRegistryProvider>
                  <LayoutProvider>
                    <WidgetRegistryProvider>
                      <CommandProvider>
                        <EnvAppFloatingWindowStackProvider>
                          <EnvAppShell navigation={navigation} standaloneTessiven={props.standaloneTessiven} standaloneFilePreview={props.standaloneFilePreview} />
                          <Show when={!props.standaloneTessiven && !props.standaloneFilePreview}>
                            <CommandPalette zIndex={ENV_APP_FLOATING_LAYER.commandPalette} />
                          </Show>
                          <NotificationContainer />
                        </EnvAppFloatingWindowStackProvider>
                      </CommandProvider>
                    </WidgetRegistryProvider>
                  </LayoutProvider>
                </ComponentRegistryProvider>
              </NotificationProvider>
            </FileBrowserDragProvider>
          </ProtocolProvider>
        </>
      </ThemeProvider>
    </FloeConfigProvider></InterfaceTypographyProvider>
  );
}

export function App() {
  const standaloneTessiven = isStandaloneTessivenWindow();
  onMount(() => {
    const dragRegionSync = installDesktopEmbeddedDragRegionSync();
    onCleanup(() => {
      dragRegionSync?.dispose();
    });
  });

  return (
    <I18nProvider>
      <EnvAppProviders standaloneTessiven={standaloneTessiven} standaloneFilePreview={new URLSearchParams(window.location.search).get('window') === FILE_PREVIEW_WINDOW} />
    </I18nProvider>
  );
}
