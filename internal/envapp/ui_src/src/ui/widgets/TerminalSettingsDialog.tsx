import type { TerminalHistoryRetentionLimits } from '@floegence/floeterm-terminal-web/live';
import { HostedSettingsPanel } from '../../../../../settings_ui/src/SettingsPanelHost';
import { ThemeCardGallery } from '../../../../../settings_ui/src/ThemeCardGallery';
import { useSettingsSearchTarget } from '../../../../../settings_ui/src/settingsSearch';
import { StableText, Button, Checkbox, Input, NumberInput, SettingsSection, SettingsList, SettingRow } from '@floegence/floe-webapp-core/ui';
import './terminal-settings.css';
import { TerminalHistorySettings } from './TerminalHistorySettings';
import type { RedevenTerminalTransport } from '../services/terminalTransport';
import { createEffect, createMemo, createSignal, createUniqueId, For, Show, lazy } from 'solid-js';
import { cn, useLayout } from '@floegence/floe-webapp-core';
import { Dialog } from '../primitives/EnvAppModal';
import { Check } from '@floegence/floe-webapp-core/icons';
import { getThemeColors, type TerminalThemeColors } from '@floegence/floeterm-terminal-web/semantic';
import {
  removeTerminalTheme,
  type TerminalMobileInputMode,
} from '../services/terminalPreferences';
import { useI18n, type I18nHelpers } from '../i18n';
import { createResolvedTerminalFont, terminalFontCatalog, TERMINAL_FONT_OPTIONS, TERMINAL_FONT_PREVIEW_SAMPLE } from '../services/terminalFonts';
import { TerminalFontStatus } from './TerminalFontStatus';
import { REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS } from '../workbench/surface/workbenchWheelInteractive';
import { redevenTerminalPresets, terminalPreset, type TerminalPreset, type TerminalThemeDocument } from '../services/terminalThemeDocument';
const TerminalThemeStudio = lazy(() => import('./TerminalThemeStudio'));

type TerminalThemeOptionId = string;

const THEME_LABEL_KEYS: Partial<Record<TerminalPreset['id'], Parameters<I18nHelpers['t']>[0]>> = {
  dark: 'terminal.settings.dark',
  light: 'terminal.settings.light',
  solarizedDark: 'terminal.settings.solarizedDark',
  monokai: 'terminal.settings.monokai',
  tokyoNight: 'terminal.settings.tokyoNight',
  terracottaDark: 'shell.themePicker.presets.terracotta-dark',
};

const TERMINAL_THEME_ITEMS: Array<{
  id: TerminalThemeOptionId;
  labelKey?: Parameters<I18nHelpers['t']>[0];
  definition?: TerminalPreset;
  custom?: TerminalThemeDocument;
}> = [
  { id: 'system', labelKey: 'terminal.settings.systemTheme' },
  ...redevenTerminalPresets.map((definition) => ({
    id: definition.id,
    labelKey: THEME_LABEL_KEYS[definition.id],
    definition,
  })),
];

const SYSTEM_THEME_ITEM = TERMINAL_THEME_ITEMS[0]!;
const TERMINAL_THEME_GROUPS = [
  {
    appearance: 'dark',
    labelKey: 'terminal.settings.dark' as const,
    items: TERMINAL_THEME_ITEMS.filter((item) => item.definition?.appearance === 'dark'),
  },
  {
    appearance: 'light',
    labelKey: 'terminal.settings.light' as const,
    items: TERMINAL_THEME_ITEMS.filter((item) => item.definition?.appearance === 'light'),
  },
] as const;

type TerminalSettingsDialogProps = {
  open: boolean;
  embedded?: boolean;
  ownerID?: string;
  followInput?: boolean;
  onFollowInputChange?: (value: boolean) => void;
  retentionTransport?: Pick<RedevenTerminalTransport, 'historyRetention' | 'configureHistoryRetention'>;
  retentionAuthority?: unknown;
  retentionSessionId?: string | null;
  retentionCanManage?: boolean;
  sharedHistoryDefaults?: TerminalHistoryRetentionLimits;
  onHistoryDefaultsSaved?: (limits: TerminalHistoryRetentionLimits) => void;
  fontReadOnly?: boolean;
  userTheme: string;
  fontSize: number;
  fontFamilyId: string;
  mobileInputMode: TerminalMobileInputMode;
  systemAppearance?: 'dark' | 'light';
  systemColors?: TerminalThemeColors;
  studioActive?: boolean;
  customThemes?: readonly {id:string; document:TerminalThemeDocument}[];
  openDesignThread?: (thread:string) => void;
  workIndicatorEnabled: boolean;
  fontScope?: 'local' | 'shared-workbench';
  minFontSize: number;
  maxFontSize: number;
  onOpenChange: (open: boolean) => void;
  onThemeChange: (value: string) => boolean | Promise<boolean>;
  onFontSizeChange: (value: number) => void;
  onFontFamilyChange: (value: string) => void;
  onMobileInputModeChange: (value: TerminalMobileInputMode) => void;
  onWorkIndicatorEnabledChange: (value: boolean) => void;
};

type MobileInputOptionCardProps = {
  selected: boolean;
  label: string;
  description: string;
  selectedLabel: string;
  tapToUseLabel: string;
  onClick: () => void;
};

function MobileInputOptionCard(props: MobileInputOptionCardProps) {
  const descriptionID = createUniqueId();
  return (
    <div class="terminal-input-choice" data-selected={props.selected}>
      <Button size="sm" variant="ghost" class="min-w-0 w-full justify-between gap-2 p-0 text-left hover:bg-transparent"
        aria-pressed={props.selected} aria-label={props.label} aria-describedby={descriptionID} onClick={props.onClick}>
        <span class="min-w-0 truncate font-medium" title={props.label}>{props.label}</span>
        <span class="shrink-0 text-[10px] font-semibold uppercase tracking-[0.12em] opacity-80">
          {props.selected ? props.selectedLabel : props.tapToUseLabel}
        </span>
      </Button>
      <p id={descriptionID} class="mt-2 text-xs leading-5 opacity-90">{props.description}</p>
    </div>
  );
}

function TerminalThemePreview(props: { colors: TerminalThemeColors; customID?: string }) {
  const normalAnsi = [
    props.colors.black,
    props.colors.red,
    props.colors.green,
    props.colors.yellow,
    props.colors.blue,
    props.colors.magenta,
    props.colors.cyan,
    props.colors.white,
  ];
  const brightAnsi = [
    props.colors.brightBlack,
    props.colors.brightRed,
    props.colors.brightGreen,
    props.colors.brightYellow,
    props.colors.brightBlue,
    props.colors.brightMagenta,
    props.colors.brightCyan,
    props.colors.brightWhite,
  ];
  return (
    <div
      class="mt-2 overflow-hidden rounded border p-2 font-mono text-[10px] leading-4 shadow-inner"
      data-theme-preset={props.customID}
      style={{
        'background-color': props.colors.background,
        'border-color': props.colors.brightBlack,
        color: props.colors.foreground,
      }}
      aria-hidden="true"
    >
      <div class="flex items-center gap-1 whitespace-nowrap">
        <span style={{ color: props.colors.green }}>~/redeven</span>
        <span style={{ color: props.colors.blue }}>&gt;</span>
        <span>pnpm dev</span>
        <span
          class="ml-auto inline-block h-3 w-1.5 align-middle"
          style={{
            'background-color': props.colors.cursor,
            'box-shadow': `0 0 0 1px ${props.colors.cursorAccent}`,
          }}
        />
      </div>
      <div class="mt-0.5 whitespace-nowrap" style={{ color: props.colors.cyan }}>
        <span data-theme-preview-role="success" style={{ color: props.colors.green }}>✓</span>
        <span class="ml-1" data-theme-preview-role="warning" style={{ color: props.colors.yellow }}>!</span>
        <span class="ml-1" data-theme-preview-role="error" style={{ color: props.colors.red }}>×</span>
        <span
          class="ml-1 underline"
          data-theme-preview-role="link"
          style={{ color: props.colors.blue }}
        >
          127.0.0.1:4173
        </span>
      </div>
      <div class="mt-0.5 inline-block px-1" style={{
        'background-color': props.colors.selectionBackground,
        color: props.colors.selectionForeground,
      }}>
        200  12ms
      </div>
      <div class="mt-1 space-y-1" data-theme-preview-palette>
        <div class="flex h-1.5 gap-1" data-theme-preview-ansi="normal">
          <For each={normalAnsi}>
            {(color) => <span class="min-w-0 flex-1 rounded-sm" style={{ 'background-color': color }} />}
          </For>
        </div>
        <div class="flex h-1.5 gap-1" data-theme-preview-ansi="bright">
          <For each={brightAnsi}>
            {(color) => <span class="min-w-0 flex-1 rounded-sm" style={{ 'background-color': color }} />}
          </For>
        </div>
      </div>
    </div>
  );
}

function TerminalThemeOptionCard(props: {
  groupName: string;
  item: (typeof TERMINAL_THEME_ITEMS)[number];
  label: string;
  colors: TerminalThemeColors;
  selected: boolean;
  failure?: string;
  onSelect: () => void;
  inputRef: (input: HTMLInputElement) => void;
}) {
  return (
    <label class="group relative block min-w-0 cursor-pointer">
      <input
        type="radio"
        name={props.groupName}
        value={props.item.id}
        checked={props.selected}
        onChange={props.onSelect}
        onFocus={(event) => {
          const card = event.currentTarget.closest('label');
          if (typeof card?.scrollIntoView === 'function') {
            card.scrollIntoView({ block: 'nearest' });
          }
        }}
        ref={props.inputRef}
        class="peer sr-only"
      />
      <span
        class={cn(
          'redeven-terminal-theme-option block min-h-[7.25rem] rounded-md border p-2.5 transition-colors',
          'peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2',
          props.selected
            ? 'border-[var(--redeven-selection-source)] bg-[var(--floe-state-selected)] shadow-sm'
            : 'border-border/70 bg-muted/[0.08] hover:border-primary/50 hover:bg-muted/[0.18]',
        )}
      >
        <span class="flex items-start justify-between gap-2">
          <span class="min-w-0 break-words text-[length:var(--floe-type-control)] font-medium leading-5 text-foreground">{props.label}</span>
          <Show when={props.selected}>
            <Check class="size-4 shrink-0 text-primary" aria-hidden="true" />
          </Show>
        </span>
        <TerminalThemePreview colors={props.colors} customID={props.item.custom ? props.item.id : undefined} />
        <Show when={props.failure}><span data-theme-error aria-hidden="true" class="mt-2 block text-xs text-destructive">{props.failure}</span></Show>
      </span>
    </label>
  );
}

export function TerminalSettingsDialog(props: TerminalSettingsDialogProps) {
  const themeGroupName = createUniqueId();
  const i18n = useI18n();
  const resolvedFont = createResolvedTerminalFont(() => props.fontFamilyId);
  let fontDetails!: HTMLDetailsElement;
  useSettingsSearchTarget('terminal', 'font', () => props.open ? fontDetails : null);
  const [fontQuery, setFontQuery] = createSignal('');
  const availableFonts = createMemo(() => TERMINAL_FONT_OPTIONS.filter((option) =>
    option.kind === 'bundled' || terminalFontCatalog.state(option.id) === 'ready' || props.fontFamilyId === option.id));
  const filteredFonts = createMemo(() => availableFonts().filter((option) =>
    option.label.toLowerCase().includes(fontQuery().trim().toLowerCase())));
  // Keep search reachable for this visit when an unavailable saved option disappears.
  const fontSearchVisible = createMemo((visible: boolean) => props.open && (visible || availableFonts().length > 8), false);
  createEffect(() => {
    if (props.open) for (const option of TERMINAL_FONT_OPTIONS) void terminalFontCatalog.ensure(option.id);
    else setFontQuery('');
  });
  const layout = useLayout();
  const isMobile = () => layout.isMobile();
  const [failedTheme, setFailedTheme] = createSignal<TerminalThemeOptionId>();
  let selectionRevision = 0;
  const [themeAnnouncement, setThemeAnnouncement] = createSignal('');
  const themeInputs = new Map<TerminalThemeOptionId, HTMLInputElement>();
  const studioActive = () => !!props.studioActive && props.open;
  const customItems = createMemo(() => (props.customThemes ?? []).map(entry => ({id:entry.id, custom:entry.document})));
  const items = createMemo(() => [...customItems(), ...TERMINAL_THEME_ITEMS]);

  const itemLabel = (item: (typeof TERMINAL_THEME_ITEMS)[number]): string => {
    if (item.custom) return item.custom.name;
    if (item.labelKey) return i18n.t(item.labelKey);
    if (item.definition) return item.definition.label;
    return i18n.t('terminal.settings.systemTheme');
  };

  const itemColors = (item: (typeof TERMINAL_THEME_ITEMS)[number]): TerminalThemeColors => (
    item.custom?.colors ?? item.definition?.colors ?? props.systemColors ?? getThemeColors(props.systemAppearance ?? 'dark')
  );

  const isThemeSelected = (id: TerminalThemeOptionId): boolean => {
    if (props.userTheme === id) return true;
    return id === 'dark' && props.userTheme !== 'system' && !terminalPreset(props.userTheme) && !customItems().some(item => item.id === props.userTheme);
  };
  const selectedItem = createMemo<(typeof TERMINAL_THEME_ITEMS)[number]>(() => items().find(item => isThemeSelected(item.id)) ?? SYSTEM_THEME_ITEM);
  const selectedDocument = (): TerminalThemeDocument => {
    const item = selectedItem();
    return item.custom ?? {version:1,kind:'terminal',name:itemLabel(item),mode:item.definition?.appearance ?? props.systemAppearance ?? 'dark',colors:itemColors(item)};
  };

  const selectTheme = async (id: TerminalThemeOptionId) => {
    const revision = ++selectionRevision;
    setFailedTheme(undefined);
    const label = itemLabel(items().find((item) => item.id === id)!);
    let applied = false;
    try {
      const result = props.onThemeChange(id);
      applied = typeof result === 'boolean' ? result : await result;
    } catch {
      // Preference adapters may reject or return false. Both restore the saved selection.
    }
    if (revision !== selectionRevision) return;
    if (applied) {
      setThemeAnnouncement(`${label}: ${i18n.t('terminal.settings.themeApplied')}`);
      return;
    }
    setFailedTheme(id);
    const previousId = selectedItem().id;
    const attemptedInput = themeInputs.get(id);
    const previousInput = themeInputs.get(previousId);
    if (attemptedInput) attemptedInput.checked = false;
    if (previousInput) previousInput.checked = true;
    setThemeAnnouncement(`${label}: ${i18n.t('terminal.settings.themeApplyFailed')}`);
  };

  return (
    <HostedSettingsPanel embedded={props.embedded} target={{ section: 'terminal', resource: props.ownerID }} open={props.open} onClose={() => props.onOpenChange(false)}
      fallback={body => (    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={i18n.t('terminal.settings.title')}
      contentClass="flex min-h-0 flex-1 flex-col overflow-hidden p-0 [&>p]:px-3 [&>p]:pt-3 [&>p]:break-words"
      class={cn(
        'redeven-terminal-settings-dialog flex flex-col overflow-hidden p-0',
        isMobile()
          ? 'h-full w-full max-w-none'
          : 'w-[min(50rem,92vw)]'
      )}
      footer={
        <Button size="sm" variant="primary" onClick={() => props.onOpenChange(false)}>
          {i18n.t('terminal.settings.close')}
        </Button>
      }
    >
{body}</Dialog>)}>
      <div
        {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS}
        class="terminal-settings-body min-h-0 min-w-0"
      >
        <SettingsSection title={i18n.t('settingsDesign.personalScope')}>
        <Show when={isMobile()}>
          <SettingsSection
            title={i18n.t('terminal.settings.mobileInputTitle')}
          >
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <MobileInputOptionCard
              selected={props.mobileInputMode === 'floe'}
              label={i18n.t('terminal.settings.floeKeyboard')}
              description={i18n.t('terminal.settings.floeKeyboardDescription')}
              selectedLabel={i18n.t('terminal.settings.selected')}
              tapToUseLabel={i18n.t('terminal.settings.tapToUse')}
              onClick={() => props.onMobileInputModeChange('floe')}
            />
            <MobileInputOptionCard
              selected={props.mobileInputMode === 'system'}
              label={i18n.t('terminal.settings.systemIme')}
              description={i18n.t('terminal.settings.systemImeDescription')}
              selectedLabel={i18n.t('terminal.settings.selected')}
              tapToUseLabel={i18n.t('terminal.settings.tapToUse')}
              onClick={() => props.onMobileInputModeChange('system')}
            />
          </div>
          </SettingsSection>
        </Show>

        <pre class="terminal-settings-preview"
          aria-label={i18n.t('terminal.settings.fontPreview')}
          style={{ 'background-color': itemColors(selectedItem()).background, color: itemColors(selectedItem()).foreground, 'font-family': resolvedFont().family, 'font-size': `${props.fontSize}px`, 'line-height': '1.5', 'font-feature-settings': '"liga" 0, "calt" 0' }}>
          {TERMINAL_FONT_PREVIEW_SAMPLE}
        </pre>

        <div class="sr-only" aria-live="polite">{themeAnnouncement()}</div>
        <SettingsList class="terminal-settings-group">
        <details class="terminal-settings-choice-details" data-terminal-preview="theme">
          <summary data-floe-autofocus>
            <span class="terminal-settings-choice-label">{i18n.t('terminal.settings.themeTitle')}</span>
            <span class="terminal-settings-choice-value">{itemLabel(selectedItem())}</span>
          </summary>
        <Show when={props.studioActive !== undefined}><TerminalThemeStudio active={studioActive()} current={selectedDocument()} currentID={selectedItem().custom ? selectedItem().id : undefined} openThread={props.openDesignThread} /></Show>
        <ThemeCardGallery active={studioActive()} locale={i18n.locale()} entries={props.customThemes ?? []} remove={props.studioActive === undefined ? undefined : removeTerminalTheme}
          fallbackName={entry => entry.id === props.userTheme ? i18n.t('terminal.settings.dark') : undefined}>
        <div
          class="grid grid-cols-1 gap-2 sm:grid-cols-2"
          role="radiogroup"
          aria-label={i18n.t('terminal.settings.themeTitle')}
        >
          <div class="sm:col-span-2">
            <TerminalThemeOptionCard groupName={themeGroupName}
              item={SYSTEM_THEME_ITEM}
              label={itemLabel(SYSTEM_THEME_ITEM)}
              colors={itemColors(SYSTEM_THEME_ITEM)}
              failure={failedTheme() === SYSTEM_THEME_ITEM.id ? i18n.t('terminal.settings.themeApplyFailed') : undefined}
              selected={isThemeSelected(SYSTEM_THEME_ITEM.id)}
              onSelect={() => selectTheme(SYSTEM_THEME_ITEM.id)}
              inputRef={(input) => themeInputs.set(SYSTEM_THEME_ITEM.id, input)}
            />
          </div>
          <For each={TERMINAL_THEME_GROUPS}>
            {(group) => {
              const labelId = `${themeGroupName}-${group.appearance}-label`;
              return (
                <div
                  class="grid grid-cols-1 gap-2 sm:col-span-2 sm:grid-cols-2"
                  role="group"
                  aria-labelledby={labelId}
                  data-theme-appearance-group={group.appearance}
                >
                  <div
                    id={labelId}
                    class="mt-1 text-xs font-semibold uppercase text-muted-foreground sm:col-span-2"
                  >
                    {i18n.t(group.labelKey)}
                  </div>
                <For each={[...customItems().filter(item => item.custom.mode === group.appearance), ...group.items]}>
                  {(item) => (
                    <TerminalThemeOptionCard groupName={themeGroupName}
                      item={item}
                      label={itemLabel(item)}
                      colors={itemColors(item)}
                      failure={failedTheme() === item.id ? i18n.t('terminal.settings.themeApplyFailed') : undefined}
                      selected={isThemeSelected(item.id)}
                      onSelect={() => selectTheme(item.id)}
                      inputRef={(input) => themeInputs.set(item.id, input)}
                    />
                  )}
                </For>
                </div>
              );
            }}
          </For>
        </div>
        </ThemeCardGallery>
        </details>
        <SettingRow class="terminal-toggle-row" title={i18n.t('terminal.settings.followInput')} control={
          <Checkbox checked={props.followInput ?? true} onChange={value => props.onFollowInputChange?.(value)} aria-label={i18n.t('terminal.settings.followInput')} size="sm" />
        } />
        </SettingsList>
        <SettingsSection
          title={i18n.t('terminal.settings.activityBorderTitle')}
        >
        <SettingsList><SettingRow class="terminal-toggle-row" title={i18n.t('terminal.settings.showRunningBorder')} control={
            <Checkbox
              checked={props.workIndicatorEnabled}
              onChange={props.onWorkIndicatorEnabledChange}
              aria-label={i18n.t('terminal.settings.showRunningBorder')}
              size="sm"
            />
        } /></SettingsList>
        </SettingsSection>
        </SettingsSection>
        <SettingsSection showHeading={props.fontScope === 'shared-workbench'} title={i18n.t(props.fontScope === 'shared-workbench' ? 'settingsDesign.widgetScope' : 'terminal.settings.fontTitle')}
          description={props.fontScope === 'shared-workbench' ? i18n.t('terminal.settings.sharedWorkbenchFontDescription') : undefined}>
        <TerminalFontStatus font={resolvedFont()} />
        <Show when={props.fontReadOnly}><p class="text-xs text-muted-foreground">{i18n.t('settings.connection.readOnly')}</p></Show>
        <SettingsList class="terminal-settings-group">
        <details ref={fontDetails} class="terminal-settings-choice-details" data-terminal-preview="font">
          <summary>
            <span class="terminal-settings-choice-label">{i18n.t('terminal.settings.fontTitle')}</span>
            <span class="terminal-settings-choice-value">{TERMINAL_FONT_OPTIONS.find(option => option.id === props.fontFamilyId)?.label ?? props.fontFamilyId}</span>
          </summary>
        <Show when={fontSearchVisible()}>
          <Input type="search" value={fontQuery()} onInput={(event) => setFontQuery(event.currentTarget.value)}
            aria-label={i18n.t('terminal.settings.fontSearch')} placeholder={i18n.t('terminal.settings.fontSearch')} />
        </Show>
        <For each={['bundled', 'local'] as const}>
          {(kind) => (
            <Show when={!fontQuery().trim() || filteredFonts().some((option) => option.kind === kind)}>
            <div class="space-y-2" data-terminal-font-group={kind}
              aria-busy={TERMINAL_FONT_OPTIONS.some((option) => option.kind === kind && ['idle', 'loading'].includes(terminalFontCatalog.state(option.id)))}>
              <div class="flex items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
                <span>{i18n.t(kind === 'bundled' ? 'terminal.settings.fontBundled' : 'terminal.settings.fontLocal')}</span>
                <Show when={kind === 'bundled' && TERMINAL_FONT_OPTIONS.some((option) => option.kind === kind && terminalFontCatalog.state(option.id) === 'unavailable')}>
                  <Button size="sm" variant="ghost" onClick={() => {
                    for (const option of TERMINAL_FONT_OPTIONS.filter((item) => item.kind === 'bundled')) void terminalFontCatalog.ensure(option.id, true);
                  }}>{i18n.t('terminal.settings.fontRetry')}</Button>
                </Show>
              </div>
              <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <For each={filteredFonts().filter((option) => option.kind === kind)}>
                  {(option) => (
                    <Button size="sm" variant={props.fontFamilyId === option.id ? 'primary' : 'outline'}
                      aria-pressed={props.fontFamilyId === option.id}
                      class="h-auto w-full flex-col items-start gap-1 py-2 text-left"
                      disabled={props.fontReadOnly || terminalFontCatalog.state(option.id) !== 'ready'}
                      onClick={() => props.onFontFamilyChange(option.id)}>
                      <span>{option.label}</span>
                      <span class="block h-6 w-full overflow-hidden" style={{ visibility: terminalFontCatalog.state(option.id) === 'ready' ? 'visible' : 'hidden' }}>
                        <span aria-hidden="true" class="text-sm font-normal"
                          style={{ 'font-family': terminalFontCatalog.resolve(option.id).family, 'font-feature-settings': '"liga" 0, "calt" 0' }}>
                          {TERMINAL_FONT_PREVIEW_SAMPLE.split('\n')[0]}
                        </span>
                      </span>
                      <span class="text-xs opacity-80">
                        <StableText reserve={[i18n.t('terminal.settings.fontLoading'), i18n.t('terminal.settings.fontUnavailable'), i18n.t('terminal.settings.fontRecommended'), i18n.t('terminal.settings.fontCompact'), '']}>{terminalFontCatalog.state(option.id) === 'loading' ? i18n.t('terminal.settings.fontLoading')
                          : terminalFontCatalog.state(option.id) !== 'ready' ? i18n.t('terminal.settings.fontUnavailable')
                          : option.id === 'jetbrains' ? i18n.t('terminal.settings.fontRecommended')
                          : option.id === 'iosevka' ? i18n.t('terminal.settings.fontCompact') : ''}</StableText>
                      </span>
                    </Button>
                  )}
                </For>
              </div>
              <Show when={kind === 'local' && TERMINAL_FONT_OPTIONS.filter((option) => option.kind === 'local').every((option) => terminalFontCatalog.state(option.id) === 'unavailable')}>
                <p class="text-xs text-muted-foreground">{i18n.t('terminal.settings.fontNoLocal')}</p>
              </Show>
            </div>
            </Show>
          )}
        </For>
        <Show when={fontQuery().trim() && filteredFonts().length === 0}>
          <p role="status" class="text-xs text-muted-foreground">{i18n.t('terminal.settings.fontNoMatches')}</p>
        </Show>
        </details>

        <SettingRow title={i18n.t('terminal.settings.fontSize')} control={
            <NumberInput
              ariaLabel={i18n.t('terminal.settings.fontSize')}
              disabled={props.fontReadOnly}
              value={props.fontSize}
              onChange={props.onFontSizeChange}
              min={props.minFontSize}
              max={props.maxFontSize}
              step={1}
              size="md"
              class="w-full sm:w-36"
            />
        } />
        </SettingsList>
        </SettingsSection>
        <Show when={props.embedded || props.retentionTransport}><TerminalHistorySettings sharedDefaults={props.sharedHistoryDefaults} onDefaultsSaved={props.onHistoryDefaultsSaved} authority={props.retentionAuthority} open={props.open} canManage={props.retentionCanManage} transport={props.retentionTransport} sessionId={props.retentionSessionId} /></Show>
      </div>
    </HostedSettingsPanel>
  );
}
