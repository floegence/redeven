import { createUniqueId, For } from 'solid-js';
import { Input, SettingsList, SettingsSection, SettingRow } from '@floegence/floe-webapp-core/ui';
import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';
import { useInterfaceTypography } from './interfaceTypography';

const labels = {
  'en-US': ['Interface text', 'Font family', 'Text size'], 'zh-CN': ['界面文字', '字体', '字号'], 'zh-TW': ['介面文字', '字型', '字級'],
  'ja-JP': ['画面の文字', 'フォント', '文字サイズ'], 'ko-KR': ['인터페이스 텍스트', '글꼴', '글자 크기'], 'de-DE': ['Oberflächentext', 'Schriftart', 'Schriftgröße'],
  'fr-FR': ["Texte de l’interface", 'Police', 'Taille du texte'], 'es-ES': ['Texto de la interfaz', 'Fuente', 'Tamaño del texto'],
  'pt-BR': ['Texto da interface', 'Fonte', 'Tamanho do texto'], 'ru-RU': ['Текст интерфейса', 'Шрифт', 'Размер текста'],
} satisfies Record<RedevenLocale, [string, string, string]>;

export function InterfaceTypographySettings(props: { locale: RedevenLocale; active: boolean }) {
  const preferences = useInterfaceTypography();
  if (!preferences) return null;
  const list = createUniqueId();
  const label = (index: number) => labels[props.locale][index];
  return <SettingsSection title={label(0)}><SettingsList>
    <SettingRow title={label(1)} control={<><Input aria-label={label(1)} list={list} maxlength={80} disabled={!props.active} placeholder="Inter" value={preferences.read().family}
      onChange={event => { if (props.active) event.currentTarget.value = preferences.update({family: event.currentTarget.value}).family; }} />
      <datalist id={list}><For each={['Inter Variable', 'Arial', 'Georgia', 'Verdana', 'Helvetica Neue', 'Noto Sans']}>
        {family => <option value={family} />}</For></datalist></>} />
    <SettingRow title={`${label(2)} (%)`} control={<Input type="number" aria-label={label(2)} min={80} max={150} step={1} disabled={!props.active} value={preferences.read().percent}
      onChange={event => { if (props.active) { const field = event.currentTarget; field.value = String(field.validity.valid && field.value ? preferences.update({percent: field.valueAsNumber}).percent : preferences.read().percent); } }} />} />
  </SettingsList></SettingsSection>;
}
