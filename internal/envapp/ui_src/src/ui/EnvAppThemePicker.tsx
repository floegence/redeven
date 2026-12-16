import { Show, Suspense, createMemo, createSignal, lazy, onCleanup, type JSX } from 'solid-js';
import { getShellThemePresetsForMode, deferAfterPaint, useTheme, type FloeShellThemeMode, type FloeThemePreset, type ThemeType } from '@floegence/floe-webapp-core';
import { exportShellTheme, type PortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { themeChoiceError, themeStudioLabel } from '../../../../settings_ui/src/themeStudioLocale';
import { ThemePreview } from '../../../../settings_ui/src/ThemePreview';
import { themeStudioEntries, themeStudioSelection } from '../../../../settings_ui/src/themeStudio';
import { ThemeCardGallery } from '../../../../settings_ui/src/ThemeCardGallery';
import { shellPresetLabel } from '../../../../../desktop/src/shared/appearanceFields';
import { BUILT_IN_SHELL_THEME_DEFAULTS } from '@floegence/floe-webapp-core/themes';
import { installClientTheme, removeClientTheme } from './services/personalThemes';
import { Button, ThemePicker } from '@floegence/floe-webapp-core/ui';
import { FlowerIcon } from '../../../../flower_ui/src/icons/FlowerIcon';
import { useI18n, type EnvAppTranslationKey } from './i18n';
import { SettingsSection } from './pages/settings/SettingsPrimitives';

const ThemeReadingSample = lazy(() => import('./file-markdown/ThemeReadingSample'));

export type EnvAppThemePickerProps = Readonly<{
  active?: boolean;
  generate?: (doc: PortableShellTheme) => void;
  onSourceChange: (source: ThemeType) => boolean | Promise<boolean>;
  onShellThemeChange: (mode: FloeShellThemeMode, presetName: string) => boolean | Promise<boolean>;
}>;

const THEME_SOURCE_OPTIONS = ['system', 'light', 'dark'] as const satisfies readonly ThemeType[];

function presetLabel(i18n: ReturnType<typeof useI18n>, preset: FloeThemePreset): string {
  return shellPresetLabel(preset, key => i18n.t(key as EnvAppTranslationKey));
}

export function EnvAppThemePicker(props: EnvAppThemePickerProps): JSX.Element {
  const theme = useTheme();
  const i18n = useI18n();
  // IMPORTANT: A deferred choice belongs to one presentation lifetime. Hiding
  // and immediately returning must not revive an unadmitted preference write.
  const presentation = createMemo(() => props.active !== false ? {} : null);
  const [error, setError] = createSignal('');
  const [pending, setPending] = createSignal('');
  let disposed = false;
  onCleanup(() => { disposed = true; });
  const studioActive = () => !!presentation() && !pending();
  const activeMode = createMemo<FloeShellThemeMode>(() => theme.resolvedTheme());
  const presets = createMemo(() => getShellThemePresetsForMode(theme.shellPresets(), activeMode()));
  const selectedPresetName = createMemo(() => theme.shellPresetForMode(activeMode())?.name);
  const selection = createMemo(() => {
    const preset = theme.shellPreset();
    return preset && themeStudioSelection(preset, presetLabel(i18n, preset));
  });
  const designAction = (source: () => PortableShellTheme | undefined) => <Show when={props.generate}>{generate =>
    <Button size="sm" variant="secondary" class="redeven-theme-design-action" icon={FlowerIcon} aria-haspopup="dialog" disabled={!studioActive()} onClick={() => {
      const document = source();
      if (document && studioActive()) generate()(document);
    }}>{themeStudioLabel(i18n.locale(), 'generate')}</Button>}
  </Show>;

  const showUpdateFailure = (error?:unknown) => setError(themeChoiceError(i18n.locale(),error,i18n.t('shell.themePicker.changeFailed')));
  const selectSource = async (source: ThemeType) => {
    const admission = presentation();
    if (!admission || pending()) return;
    if (source === theme.theme()) {
      setError('');
      return;
    }
    setError('');
    setPending(`mode-${source}`);
    try {
      await new Promise<void>(deferAfterPaint);
      if (disposed || presentation() !== admission) return;
      if (!await props.onSourceChange(source)) {
        showUpdateFailure();
        return;
      }
      setError('');
    } catch (error) {
      if (!disposed) showUpdateFailure(error);
    } finally {
      if (!disposed) setPending('');
    }
  };
  const selectPreset = async (preset: FloeThemePreset) => {
    const admission = presentation();
    if (!admission || pending()) return;
    if (preset.name === selectedPresetName()) {
      setError('');
      return;
    }
    const mode = activeMode();
    setError('');
    setPending(preset.name);
    try {
      await new Promise<void>(deferAfterPaint);
      if (disposed || presentation() !== admission) return;
      if (!await props.onShellThemeChange(mode, preset.name)) {
        showUpdateFailure();
        return;
      }
      setError('');
    } catch (error) {
      if (!disposed) showUpdateFailure(error);
    } finally {
      if (!disposed) setPending('');
    }
  };
  // IMPORTANT: Published Floe owns the only appearance view and keyboard mechanics.
  // This adapter preserves the preference owner and rejects hidden admission.
  return (
    <SettingsSection title={i18n.t('shell.themePicker.title')} actions={<Show when={selection()}>{designAction(() => selection()?.current)}</Show>}>
    <div data-envapp-theme-menu="inline" role="region" aria-label={i18n.t('shell.themePicker.title')}>
      <ThemeCardGallery active={studioActive()} locale={i18n.locale()} entries={themeStudioEntries().filter(entry => entry.document.mode === activeMode())}
        fallbackName={({ id, document }) => theme.shellPresetForMode(document.mode)?.name === id ? i18n.t(`shell.themePicker.presets.${BUILT_IN_SHELL_THEME_DEFAULTS[document.mode]}` as EnvAppTranslationKey) : undefined}
        remove={removeClientTheme}>
      <ThemePicker mode={theme.theme()} modes={THEME_SOURCE_OPTIONS.map(value => ({ value, label: i18n.t(`shell.themePicker.mode.${value}` as EnvAppTranslationKey) }))}
        studio={(() => {
          const selected = selection();
          if (!selected) return undefined;
          return { ...selected, active: studioActive(), label: key => themeStudioLabel(i18n.locale(), key),
            renderPreview: (draft, inspect) => <ThemePreview preset={draft()} locale={i18n.locale()} inspect={inspect} readingSample={<Suspense><ThemeReadingSample locale={i18n.locale()} /></Suspense>} action={designAction(() => exportShellTheme(draft()))} />,
            save: async (doc, existingID) => {
              if (!presentation()) throw new Error('Inactive');
              await installClientTheme(doc, existingID);
            } };
        })()}
        modeLabel={i18n.t('shell.themePicker.modeLabel')} presets={presets()} selectedPreset={selectedPresetName()} presetLabel={preset => presetLabel(i18n, preset)}
        presetsLabel={i18n.t('shell.themePicker.themesLabel')} pending={pending()} pendingLabel={i18n.t('shell.themePicker.switching')}
        onModeChange={value => void selectSource(value as ThemeType)} onPresetChange={preset => void selectPreset(preset)} />
      </ThemeCardGallery>
      <p class="mt-2 text-xs text-destructive empty:hidden" role="alert" aria-atomic="true">{error()}</p>
    </div>
    </SettingsSection>
  );
}
