import { useSettingsPresentation } from '../../../../../../../settings_ui/src/SettingsPanelHost';
import { BugIcon } from '@floegence/floe-webapp-core/icons';
import { useEnvSettingsPage } from '../EnvSettingsPageContext';
import { SettingsSection } from '../SettingsPrimitives';
import { EnvDebugConsoleSettingsPanel } from '../../EnvDebugConsoleSettingsPanel';
import { useI18n } from '../../../i18n';

export function DebugConsoleSection() {
  const ctx = useEnvSettingsPage();
  const i18n = useI18n();

  const presented = useSettingsPresentation('debug_console');
  const canInteract = () => presented() && ctx.activeSection() === 'debug_console';

  return (
    <SettingsSection
      variant="page"
      icon={BugIcon}
      title={i18n.t('debugConsoleSettings.title')}
    >
      <EnvDebugConsoleSettingsPanel
        enabled={ctx.env.debugConsoleEnabled()}
        canInteract={canInteract()}
        onEnabledChange={value => { if (canInteract()) ctx.env.setDebugConsoleEnabled(value); }}
      />
    </SettingsSection>
  );
}
