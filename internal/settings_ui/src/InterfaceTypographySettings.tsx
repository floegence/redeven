import { createEffect, createMemo, createSignal } from 'solid-js';
import { Combobox, Input, SettingsList, SettingsSection, SettingRow } from '@floegence/floe-webapp-core/ui';
import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';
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
  return <SettingsSection title={label(0)}><SettingsList>
    <SettingRow title={label(1)} control={<Combobox ariaLabel={label(1)} class="w-full" disabled={!props.active} open={open() && props.active}
      onOpenChange={value => value && props.active ? setOpen(true) : close()} onQueryChange={setQuery} options={options()} value={preferences.read().family}
      renderOption={option => <span style={{'font-family': option.value ? `${JSON.stringify(option.value)}, sans-serif` : undefined}}>{option.label}</span>}
      onChange={family => { if (props.active) preferences.update({family}); }} />} />
    <SettingRow title={`${label(2)} (%)`} control={<Input type="number" aria-label={label(2)} min={80} max={150} step={1} disabled={!props.active} value={preferences.read().percent}
      onChange={event => { if (props.active) { const field = event.currentTarget; field.value = String(field.validity.valid && field.value ? preferences.update({percent: field.valueAsNumber}).percent : preferences.read().percent); } }} />} />
  </SettingsList></SettingsSection>;
}
