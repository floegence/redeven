import { SettingsSelect as Select } from '../SettingsSelect';
import { createSignal, createEffect } from 'solid-js';
import { Database } from '@floegence/floe-webapp-core/icons';
import { Button } from '@floegence/floe-webapp-core/ui';
import { useEnvSettingsPage } from '../EnvSettingsPageContext';
import { SettingsSection, SettingsList, AutoSaveIndicator, SettingRow } from '../SettingsPrimitives';
import { createSettingsAutosave } from '../createSettingsAutosave';
import { useI18n } from '../../../i18n';


export function LoggingSection() {
  const ctx = useEnvSettingsPage();
  const canEdit = () => ctx.canInteract() && ctx.canAdmin();
  const i18n = useI18n();

  const [logFormat, setLogFormat] = createSignal('');
  const [logLevel, setLogLevel] = createSignal('');
  const { dirty, saving, savedAt, error, changed, retry } = createSettingsAutosave(
    canEdit,
    () => ctx.saveSettings({ log_format: logFormat(), log_level: logLevel() }),
    () => i18n.t('loggingSettings.saveFailed'),
  );

  createEffect(() => {
    const s = ctx.settings();
    if (!s) return;
    if (!dirty()) {
      setLogFormat(String(s.logging?.log_format ?? ''));
      setLogLevel(String(s.logging?.log_level ?? ''));
    }
  });


  return (
    <SettingsSection
      variant="page"
      icon={Database}
      title={i18n.t('loggingSettings.title')}
      feedback={error() ? [{ id: 'save', severity: 'error', summary: error()!, actions: <Button size="sm" variant="outline" disabled={!canEdit() || saving()} onClick={retry}>{i18n.t('common.actions.retry')}</Button> }] : []}
      badge={i18n.t('loggingSettings.restartRequired')}
      badgeVariant="warning"
      actions={<AutoSaveIndicator dirty={dirty()} saving={saving()} error={error()} savedAt={savedAt()} enabled={canEdit()} />}
    >
      <SettingsList>
        <SettingRow
          title={i18n.t('loggingSettings.formatLabel')}
          control={
          <Select section="logging"
            ariaLabel={i18n.t('loggingSettings.formatLabel')}
            value={logFormat()} onChange={(v) => { setLogFormat(v); changed(); }} disabled={!canEdit()}
            options={[{ value: '', label: i18n.t('loggingSettings.defaultJson') }, { value: 'json', label: 'json' }, { value: 'text', label: 'text' }]}
            class="w-44"
          />
          }
        />
        <SettingRow
          title={i18n.t('loggingSettings.levelLabel')}
          control={
          <Select section="logging"
            ariaLabel={i18n.t('loggingSettings.levelLabel')}
            value={logLevel()} onChange={(v) => { setLogLevel(v); changed(); }} disabled={!canEdit()}
            options={[{ value: '', label: i18n.t('loggingSettings.defaultInfo') }, { value: 'debug', label: 'debug' }, { value: 'info', label: 'info' }, { value: 'warn', label: 'warn' }, { value: 'error', label: 'error' }]}
            class="w-44"
          />
          }
        />
      </SettingsList>
    </SettingsSection>
  );
}
