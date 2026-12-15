import { createEffect, createMemo, createSignal, createUniqueId, Show } from 'solid-js';
import { Button, Combobox, Input, SettingsList, SettingsSection, SettingRow } from '@floegence/floe-webapp-core/ui';
import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';
import { useSettingsSearchTarget } from './settingsSearch';
import { useInterfaceTypography } from './interfaceTypography';

const labels = {
  'en-US': ['Interface text', 'Font family', 'Text size'], 'zh-CN': ['界面文字', '字体', '字号'], 'zh-TW': ['介面文字', '字型', '字級'],
  'ja-JP': ['画面の文字', 'フォント', '文字サイズ'], 'ko-KR': ['인터페이스 텍스트', '글꼴', '글자 크기'], 'de-DE': ['Oberflächentext', 'Schriftart', 'Schriftgröße'],
  'fr-FR': ["Texte de l’interface", 'Police', 'Taille du texte'], 'es-ES': ['Texto de la interfaz', 'Fuente', 'Tamaño del texto'],
  'pt-BR': ['Texto da interface', 'Fonte', 'Tamanho do texto'], 'ru-RU': ['Текст интерфейса', 'Шрифт', 'Размер текста'],
} satisfies Record<RedevenLocale, [string, string, string]>;
const defaultFamily = {
  'en-US':'Default','zh-CN':'默认','zh-TW':'預設','ja-JP':'既定','ko-KR':'기본값','de-DE':'Standard','fr-FR':'Par défaut','es-ES':'Predeterminada','pt-BR':'Padrão','ru-RU':'По умолчанию',
} satisfies Record<RedevenLocale,string>;

export function InterfaceTypographySettings(props: { locale: RedevenLocale; active: boolean }) {
  const preferences = useInterfaceTypography();
  if (!preferences) return null;
  const [open, setOpen] = createSignal(false), [query, setQuery] = createSignal('');
  const close = () => { setOpen(false); setQuery(''); };
  createEffect(() => { if (!props.active) close(); });
  const options = createMemo(() => {
    const typed = query().trim();
    const families = new Set(['Inter Variable', 'Arial', 'Georgia', 'Verdana', 'Helvetica Neue', 'Noto Sans', preferences.read().family]);
    if (typed && typed.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(typed)) families.add(typed);
    families.delete('');
    return [{value: '', label: `${defaultFamily[props.locale]} · Inter`}, ...Array.from(families, family => ({value: family, label: family}))];
  });
  const label = (index: number) => labels[props.locale][index];
  let font!: HTMLElement;
  useSettingsSearchTarget('appearance', 'font', () => props.active ? font : null);
  const presentedOpen = createMemo(() => open() && props.active);
  return <SettingsSection ref={font} title={label(0)}><SettingsList>
    <SettingRow title={label(1)} control={<Combobox ariaLabel={label(1)} class="w-full" disabled={!props.active} open={presentedOpen()}
      onOpenChange={value => value && props.active ? setOpen(true) : close()} onQueryChange={setQuery} options={options()} value={preferences.read().family}
      renderOption={option => <span style={{'font-family': option.value ? `${JSON.stringify(option.value)}, sans-serif` : undefined}}>{option.label}</span>}
      onChange={family => { if (props.active) preferences.update({family}); }} />} />
    <SettingRow title={label(2)} control={<TextScaleControl label={label(2)} locale={props.locale} min={80} max={150} step={1}
      active={props.active} value={preferences.read().percent} onChange={percent => preferences.update({ percent })} />} />
  </SettingsList></SettingsSection>;
}

const scaleLabels = {
  'en-US': ['Reset', 'Range', 'Step'], 'zh-CN': ['还原', '范围', '步长'], 'zh-TW': ['還原', '範圍', '間距'],
  'ja-JP': ['リセット', '範囲', '刻み幅'], 'ko-KR': ['초기화', '범위', '간격'], 'de-DE': ['Zurücksetzen', 'Bereich', 'Schrittweite'],
  'fr-FR': ['Réinitialiser', 'Plage', 'Pas'], 'es-ES': ['Restablecer', 'Intervalo', 'Paso'],
  'pt-BR': ['Redefinir', 'Intervalo', 'Passo'], 'ru-RU': ['Сбросить', 'Диапазон', 'Шаг'],
} satisfies Record<RedevenLocale, [string, string, string]>;

export function TextScaleControl(props: {
  locale: RedevenLocale; label: string; active: boolean; min: number; max: number; step: number;
  value: number; onChange: (value: number) => void;
}) {
  const [invalid, setInvalid] = createSignal(false);
  const hintID = createUniqueId();
  const label = (index: number) => scaleLabels[props.locale][index];
  const commit = (input: HTMLInputElement) => {
    if (!props.active) return;
    const valid = input.value !== '' && input.validity.valid;
    setInvalid(!valid);
    if (valid) props.onChange(input.valueAsNumber);
    input.value = String(props.value);
  };
  return <div class="min-w-0 space-y-1">
    <div class="flex flex-wrap items-center gap-2">
      <div class="flex w-28 max-w-full items-center gap-2 text-xs">
        <Input type="number" aria-label={props.label} min={props.min} max={props.max} step={props.step}
          aria-describedby={invalid() ? hintID : undefined} value={props.value} disabled={!props.active}
          onInput={() => setInvalid(false)} onChange={event => commit(event.currentTarget)} />
        <span aria-hidden="true">%</span>
      </div>
      <Button variant="ghost" size="sm" disabled={!props.active || props.value === 100 && !invalid()}
        aria-label={`${label(0)} · ${props.label} 100%`} onClick={() => { setInvalid(false); props.onChange(100); }}>{label(0)}</Button>
    </div>
    <Show when={invalid()}><p id={hintID} class="text-xs text-destructive" role="alert">
      {label(1)} {props.min}%–{props.max}% · {label(2)} {props.step}%
    </p></Show>
  </div>;
}
