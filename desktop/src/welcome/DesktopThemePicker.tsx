import { createMemo, createSignal, onCleanup } from 'solid-js';
import { getShellThemePresetsForMode, deferAfterPaint, type FloeShellThemeMode, type FloeThemePreset } from '@floegence/floe-webapp-core';
import { redevenShellPresets, shellPresetLabel } from '../shared/appearanceFields';
import { ThemePicker } from '@floegence/floe-webapp-core/ui';
import type { DesktopI18n, DesktopTranslationKey } from '../shared/i18n';
import type { DesktopThemeSource } from '../shared/desktopTheme';
import { themeStudioPresets } from '../../../internal/settings_ui/src/themeStudio';
import { themeChoiceError } from '../../../internal/settings_ui/src/themeStudioLocale';

export type DesktopThemePickerSnapshot = Readonly<{
  source: DesktopThemeSource;
  resolvedTheme: FloeShellThemeMode;
  shellThemes: Readonly<Record<FloeShellThemeMode, string>>;
}>;

export type DesktopThemePickerProps = Readonly<{
  active?: boolean;
  snapshot: DesktopThemePickerSnapshot;
  i18n: DesktopI18n;
  onSourceChange: (source: DesktopThemeSource) => DesktopThemePickerSnapshot | Promise<DesktopThemePickerSnapshot>;
  onShellThemeChange: (mode: FloeShellThemeMode, presetName: string) => DesktopThemePickerSnapshot | Promise<DesktopThemePickerSnapshot>;
}>;

const THEME_SOURCE_OPTIONS = ['system', 'light', 'dark'] as const satisfies readonly DesktopThemeSource[];

function translationKey(value: string): DesktopTranslationKey {
  return value as DesktopTranslationKey;
}

function sourceLabelKey(source: DesktopThemeSource): DesktopTranslationKey {
  return translationKey(`shell.themePicker.mode.${source}`);
}

export function desktopThemePresetLabel(i18n: DesktopI18n, preset: FloeThemePreset): string {
  return shellPresetLabel(preset, key => i18n.t(translationKey(key)));
}

export function desktopThemePresetsForMode(mode: FloeShellThemeMode): readonly FloeThemePreset[] {
  return getShellThemePresetsForMode([...redevenShellPresets, ...themeStudioPresets()], mode);
}

export function DesktopThemePicker(props: DesktopThemePickerProps) {
  // IMPORTANT: A deferred choice belongs to one presentation lifetime. Hiding
  // and immediately returning must not revive an unadmitted preference write.
  const presentation = createMemo(() => props.active !== false ? {} : null);
  const [error, setError] = createSignal('');
  const [pending, setPending] = createSignal('');
  let disposed = false;
  onCleanup(() => { disposed = true; });
  const activeMode = createMemo<FloeShellThemeMode>(() => (
    props.snapshot.source === 'system' ? props.snapshot.resolvedTheme : props.snapshot.source
  ));
  const presets = createMemo(() => desktopThemePresetsForMode(activeMode()));
  const selectedPresetName = createMemo(() => props.snapshot.shellThemes[activeMode()]);

  const showUpdateFailure = (error?:unknown) => {
    setError(themeChoiceError(props.i18n.locale,error,props.i18n.t(translationKey('shell.themePicker.changeFailed'))));
  };

  const selectSource = async (source: DesktopThemeSource) => {
    const admission = presentation();
    if (!admission || pending()) return;
    if (source === props.snapshot.source) {
      setError('');
      return;
    }
    setError('');
    setPending(`mode-${source}`);
    try {
      await new Promise<void>(deferAfterPaint);
      if (disposed || presentation() !== admission) return;
      const result = await props.onSourceChange(source);
      if (result.source !== source) {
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
    const mode = activeMode();
    if (preset.name === props.snapshot.shellThemes[mode]) {
      setError('');
      return;
    }
    setError('');
    setPending(preset.name);
    try {
      await new Promise<void>(deferAfterPaint);
      if (disposed || presentation() !== admission) return;
      const result = await props.onShellThemeChange(mode, preset.name);
      if (result.shellThemes[mode] !== preset.name) {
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

  // IMPORTANT: Welcome and Env consume the same published appearance surface.
  // This adapter owns only native theme persistence and pending validation.
  return <><ThemePicker mode={props.snapshot.source}
    modes={THEME_SOURCE_OPTIONS.map(value => ({ value, label: props.i18n.t(sourceLabelKey(value)) }))}
    modeLabel={props.i18n.t('shell.themePicker.modeLabel')} presets={presets()} selectedPreset={selectedPresetName()}
    presetLabel={preset => desktopThemePresetLabel(props.i18n, preset)} presetsLabel={props.i18n.t('shell.themePicker.themesLabel')}
    pending={pending()} pendingLabel={props.i18n.t('shell.themePicker.switching')}
    onModeChange={value => void selectSource(value as DesktopThemeSource)} onPresetChange={preset => void selectPreset(preset)} />
    <span class="sr-only" role="alert" aria-atomic="true">{error()}</span></>;

}
