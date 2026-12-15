import { createMemo, Show } from 'solid-js';
import { FileCode } from '@floegence/floe-webapp-core/icons';
import { useEnvSettingsPage } from '../EnvSettingsPageContext';
import { SettingsSection, SettingsList, CopyButton, SettingRow } from '../SettingsPrimitives';
import { useI18n } from '../../../i18n';

export function ConfigFileSection() {
  const ctx = useEnvSettingsPage();
  const i18n = useI18n();

  const configPath = createMemo(() => ctx.settings.loading || ctx.settings.error ? '' : ctx.settings()?.config_path ?? '');
  const status = () => ctx.settings.loading ? i18n.t('floeControls.loading')
    : ctx.settings.error ? i18n.t('settingsDesign.settingsReadFailed') : i18n.t('settings.connection.notProvided');

  return (
    <SettingsSection
      variant="page"
      icon={FileCode}
      title={i18n.t('settings.configFile.title')}
    >
      <SettingsList>
        <SettingRow
          title={i18n.t('settingsDesign.fileLocation')}
          description={i18n.t('settings.configFile.readOnlyRuntimeManaged')}
          control={<Show when={configPath()} fallback={<span role="status" class="text-xs text-muted-foreground">{status()}</span>}>
            <div class="settings-copy-value">
              <code title={configPath()}>{configPath()}</code>
              <CopyButton value={configPath()} />
            </div>
          </Show>}
        />
      </SettingsList>
    </SettingsSection>
  );
}
