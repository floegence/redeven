import { Show, createSignal, createEffect } from 'solid-js';
import { Code } from '@floegence/floe-webapp-core/icons';
import { Button, Input, Checkbox } from '@floegence/floe-webapp-core/ui';
import { useEnvSettingsPage } from '../EnvSettingsPageContext';
import { SettingsSection, SettingsList, AutoSaveIndicator, SettingRow } from '../SettingsPrimitives';
import { CodeRuntimeSettingsCard } from '../CodeRuntimeSettingsCard';
import { formatUnknownError } from '../../../maintenance/shared';
import { createSettingsAutosave } from '../createSettingsAutosave';
import { useI18n } from '../../../i18n';

const DEFAULT_CODE_SERVER_PORT_MIN = 20000;
const DEFAULT_CODE_SERVER_PORT_MAX = 21000;

function normalizePortRange(min: number, max: number) {
  let m = Number(min), M = Number(max);
  if (!Number.isFinite(m)) m = 0;
  if (!Number.isFinite(M)) M = 0;
  if (m <= 0 || M <= 0 || M > 65535 || m >= M) return { use_default: true, effective_min: DEFAULT_CODE_SERVER_PORT_MIN, effective_max: DEFAULT_CODE_SERVER_PORT_MAX };
  if (m < 1024) m = 1024; if (M < 1024) M = 1024;
  if (m >= M) return { use_default: true, effective_min: DEFAULT_CODE_SERVER_PORT_MIN, effective_max: DEFAULT_CODE_SERVER_PORT_MAX };
  return { use_default: false, effective_min: m, effective_max: M };
}

export function CodespacesSection() {
  const ctx = useEnvSettingsPage();
  const canEdit = () => ctx.canInteract() && ctx.canAdmin();
  const i18n = useI18n();

  const [useDefaults, setUseDefaults] = createSignal(true);
  const [portMin, setPortMin] = createSignal<number | ''>('');
  const [portMax, setPortMax] = createSignal<number | ''>('');
  const validRange = () => useDefaults() || (
    Number.isInteger(portMin()) && Number.isInteger(portMax()) && Number(portMin()) >= 1024
    && Number(portMax()) <= 65535 && Number(portMin()) < Number(portMax())
  );
  const { dirty, saving, savedAt, error, changed, retry } = createSettingsAutosave(
    () => canEdit() && validRange(),
    () => ctx.saveSettings({
      code_server_port_min: useDefaults() ? 0 : Number(portMin()),
      code_server_port_max: useDefaults() ? 0 : Number(portMax()),
    }),
    () => i18n.t('codespacesSettings.saveFailed'),
  );

  createEffect(() => {
    const s = ctx.settings();
    if (!s) return;
    if (!dirty()) {
      const m = Number(s?.codespaces?.code_server_port_min ?? 0);
      const M = Number(s?.codespaces?.code_server_port_max ?? 0);
      const r = normalizePortRange(m, M);
      setUseDefaults(r.use_default);
      setPortMin(r.use_default ? '' : r.effective_min);
      setPortMax(r.use_default ? '' : r.effective_max);
    }
  });

  return (
    <div class="codespaces-settings">
      <h1 class="sr-only">{i18n.t('settings.nav.codespaces')}</h1>
      <CodeRuntimeSettingsCard
        status={ctx.codeRuntimeStatus.error ? null : ctx.codeRuntimeStatus()} loading={ctx.codeRuntimeStatus.loading}
        error={ctx.codeRuntimeStatus.error ? formatUnknownError(ctx.codeRuntimeStatus.error) || i18n.t('codeRuntime.statusReadFailed') : null}
        localPrepareFailure={ctx.codeRuntimeLocalPrepareFailure()}
        localPrepareCancelled={ctx.codeRuntimeLocalPrepareCancelled()}
        prepareProgress={ctx.codeRuntimePrepareProgress()}
        canInteract={ctx.canInteract()}
        canManage={ctx.canManageCodeRuntime()} actionLoading={ctx.codeRuntimeActionLoading()}
        cancelLoading={ctx.codeRuntimeCancelLoading()} selectionLoadingVersion={ctx.codeRuntimeSelectionLoadingVersion()}
        removeVersionLoading={ctx.codeRuntimeRemoveVersionLoading()}
        installMethod={ctx.codeRuntimeInstallMethod()}
        desktopTransferAvailable={ctx.desktopCodeRuntimeTransferAvailable()}
        onInstallMethodChange={ctx.setCodeRuntimeInstallMethod}
        onRefresh={() => ctx.refreshCodeRuntimeStatus()} onPrepare={() => ctx.prepareManagedCodeRuntime()}
        onSelectVersion={(v) => ctx.selectManagedCodeRuntimeVersion(v)} onRemoveVersion={(v) => ctx.removeManagedCodeRuntimeVersion(v)}
        onCancel={() => ctx.cancelManagedCodeRuntimeOperation()}
      />

      <SettingsSection
        icon={Code} title={i18n.t('codespacesSettings.title')}
        feedback={error() ? [{ id: 'save', severity: 'error', summary: error()!, actions: <Button size="sm" variant="outline" disabled={!canEdit() || saving()} onClick={retry}>{i18n.t('common.actions.retry')}</Button> }] : []}
        actions={<AutoSaveIndicator dirty={dirty()} saving={saving()} error={error()} savedAt={savedAt()} enabled={canEdit()} />}
      >
        {/* Port range card */}
        <SettingsList>
          <SettingRow
            title={i18n.t('codespacesSettings.portRange')}
            control={
              <div class="min-w-0 space-y-1">
              <div class="settings-port-controls">
                <div class="settings-port-pair">
                  <Input id="settings-port-min" type="number" aria-invalid={!validRange()} aria-describedby={validRange() ? undefined : 'settings-port-error'} min={1024} max={65535}
                    aria-label={i18n.t('settingsDesign.startPort')}
                    value={useDefaults() ? String(DEFAULT_CODE_SERVER_PORT_MIN) : portMin() === '' ? '' : String(portMin())}
                    onInput={(e) => { const v = e.currentTarget.value.trim(); setPortMin(v ? Number(v) : ''); changed(); }}
                    size="sm" disabled={!canEdit() || useDefaults()} />
                  <span aria-hidden="true">–</span>
                  <Input id="settings-port-max" type="number" aria-invalid={!validRange()} aria-describedby={validRange() ? undefined : 'settings-port-error'} min={1024} max={65535}
                    aria-label={i18n.t('settingsDesign.endPort')}
                    value={useDefaults() ? String(DEFAULT_CODE_SERVER_PORT_MAX) : portMax() === '' ? '' : String(portMax())}
                    onInput={(e) => { const v = e.currentTarget.value.trim(); setPortMax(v ? Number(v) : ''); changed(); }}
                    size="sm" disabled={!canEdit() || useDefaults()} />
                </div>
                  <Checkbox label={i18n.t('codespacesSettings.useDefaultRange')} checked={useDefaults()} onChange={(v) => {
                    setUseDefaults(Boolean(v));
                    if (!v && portMin() === '' && portMax() === '') {
                      setPortMin(DEFAULT_CODE_SERVER_PORT_MIN);
                      setPortMax(DEFAULT_CODE_SERVER_PORT_MAX);
                    }
                    changed();
                  }} disabled={!canEdit()} />
              </div>
              <Show when={!validRange()}><p id="settings-port-error" role="alert" class="text-xs text-destructive">{i18n.t('codespacesSettings.invalidRange')}</p></Show>
              </div>
            }
          />
        </SettingsList>
      </SettingsSection>
    </div>
  );
}
