import { StatusRegion, StableText, Button, Checkbox, Input, SegmentedControl } from '@floegence/floe-webapp-core/ui';
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, type ComponentProps, type JSX } from 'solid-js';
import { AlertCircle, ArrowLeft, Check, ChevronRight, Clock, FileText, Globe, Key, Refresh, Shield } from '@floegence/floe-webapp-core/icons';
import { type AddressRecoveryTarget, runtimeConnectionIsOnThisDevice } from '../shared/desktopEnvironmentConnection';
import type { DesktopTranslationKey } from '../shared/i18n';
import { desktopSettingsDraftRequiresRuntimeRestart, deriveDesktopAccessDraftModel, validateDesktopAccessDraft } from '../shared/desktopAccessModel';
import { busyStateMatchesAction } from './launcherBusyState';
import { EnvironmentSettingsPanel } from './EnvironmentSettingsDialog';
import { LocalCertificateSettings } from './LocalCertificateSettings';
import { createTwoFactorSettings, TwoFactorSettings } from './TwoFactorSettings';
import { DesktopTooltip } from './DesktopTooltip';
import type { EnvironmentAccessSettingsForm } from './App';
import './EnvironmentAccessWorkflow.css';

type Page = 'overview' | 'access' | 'security' | 'password' | 'guard' | 'factor' | 'prepare' | 'certificate' | 'review';
type Task = 'access' | 'password' | 'remove' | 'enroll';
type Props = ComponentProps<typeof EnvironmentAccessSettingsForm> & { connection: (configure: (target: AddressRecoveryTarget) => void) => JSX.Element };

/** Navigation is local to this opening. The settings session remains the only access-draft owner. */
export function EnvironmentAccessWorkflow(props: Props) {
  const t = (key: DesktopTranslationKey) => props.i18n.t(key);
  const [page, setPage] = createSignal<Page>('overview');
  const [task, setTask] = createSignal<Task>('access');
  const [continuation, setContinuation] = createSignal<'http' | 'password' | 'remove'>();
  const [advancedOpen, setAdvancedOpen] = createSignal(false);
  const [password, setPassword] = createSignal('');
  const [confirmation, setConfirmation] = createSignal('');
  createEffect(on(() => Boolean(password() || confirmation()), dirty => props.onPasswordStepDirty?.(dirty)));
  const [localError, setLocalError] = createSignal('');
  const [notice, setNotice] = createSignal<DesktopTranslationKey>();
  const [certificateReady, setCertificateReady] = createSignal(false);
  const [certificateStatus, setCertificateStatus] = createSignal<DesktopTranslationKey>('environmentStatus.checking');
  const passwordTitleID = createUniqueId();
  const passwordTimingID = createUniqueId();
  const passwordRemovalHelpID = createUniqueId();
  let root: HTMLDivElement | undefined;
  let alive = true;
  onCleanup(() => { alive = false; });
  const security = createTwoFactorSettings({
    get environmentID() { return props.snapshot.environment_id; },
    get runtimeStartedAt() { return props.snapshot.runtime_started_at_unix_ms; },
    get available() { return props.available; },
    get open() { return props.open && Boolean(props.security); },
    get i18n() { return props.i18n; },
    manage: request => props.security!(request),
    configureHTTPS: () => {
      setTask('enroll'); props.updateDraftField('local_ui_protocol', 'https'); go('prepare');
    },
    onCompleted: action => {
      if (action === 'disable') {
        setNotice('accessFlow.securityDisabled');
        const next = continuation(); setContinuation(undefined);
        if (next === 'http') { continueAccess(); return; }
        if (next === 'password') { go('password'); return; }
        if (next === 'remove') { removePassword(); return; }
      } else { setContinuation(undefined); setNotice('security.done'); }
      go('security');
    },
  });
  const options = createMemo(() => ({
    local_ui_password_configured: props.baselineSnapshot.local_ui_password_configured,
    runtime_password_required: props.baselineSnapshot.runtime_password_required,
    security: security.status(),
  }));
  const access = createMemo(() => deriveDesktopAccessDraftModel(props.draft, options()));
  const baseline = createMemo(() => deriveDesktopAccessDraftModel(props.baselineSnapshot.draft, options()));
  const validation = createMemo(() => validateDesktopAccessDraft(props.draft, options()));
  const pending = () => desktopSettingsDraftRequiresRuntimeRestart(props.baselineSnapshot.draft, props.draft);
  const savedPending = () => props.snapshot.runtime_configuration_pending;
  const saving = createMemo(() => busyStateMatchesAction(props.busyState, 'save_settings'));
  const protectedAccess = () => security.status()?.enabled || security.status()?.recovery_pending;
  const passwordActionAvailable = () => !saving() && (!props.security || !props.runtimeRunning || (Boolean(security.status()) && !security.busy()));
  const passwordActionLabel = () => props.baselineSnapshot.local_ui_password_configured ? 'accessFlow.changePassword' : 'accessFlow.setPassword';
  const remote = () => Boolean(props.snapshot.runtime_connection && !runtimeConnectionIsOnThisDevice(props.snapshot.runtime_connection));
  const scope = (network: boolean) => t(network ? 'settings.sharedLocalNetworkLabel' : remote() ? 'settings.environmentOnlyLabel' : 'settings.localOnlyLabel');
  function securitySummary(factorOnly = false) {
    const state = security.status();
    if (!state) return t(security.busy() ? 'environmentStatus.checking' : 'security.unavailable');
    if (state.recovery_pending) return t('security.locked');
    if (factorOnly) return t(state.enabled ? 'security.on' : 'security.off');
    return t(state.enabled ? 'accessFlow.passwordAndFactor' : state.password_configured ? 'settings.passwordSet' : 'settings.noPassword');
  }
  function clearPasswordStep() {
    setPassword('');
    setConfirmation('');
  }
  function go(next: Page) {
    if (page() === 'password') clearPasswordStep();
    setLocalError(''); setPage(next);
    queueMicrotask(() => {
      const viewport = root?.querySelector<HTMLElement>('.environment-settings-panel:not([hidden]) > .environment-settings-scroll');
      if (viewport) viewport.scrollTop = 0;
      root?.querySelector<HTMLElement>('[data-flow-heading]')?.focus({ preventScroll: true });
    });
  }
  function back() { security.close(); setContinuation(undefined); go('overview'); }
  function fail(key: DesktopTranslationKey, id?: string) {
    setLocalError(t(key));
    queueMicrotask(() => {
      const field = id ? root?.querySelector<HTMLElement>(`#${id}`) : root?.querySelector<HTMLElement>('[data-flow-error]');
      field?.focus({ preventScroll: true });
      const viewport = field?.closest<HTMLElement>('.environment-settings-scroll');
      if (field && viewport) viewport.scrollTop += Math.min(0, field.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 12)
        + Math.max(0, field.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom + 24);
    });
  }
  function beginFactor(action: 'setup' | 'replace' | 'rotate' | 'disable') {
    go('factor'); security.begin(action);
  }
  function continueAccess(prepareCertificate = true) {
    const result = validation();
    if (result.address_error_key) { go('access'); fail(result.address_error_key, 'local-ui-port'); return; }
    if (result.protocol_error_key === 'settings.protocolRequired') { fail(result.protocol_error_key); return; }
    if (props.draft.local_ui_protocol === 'http' && protectedAccess()) {
      setContinuation('http'); go('guard'); return;
    }
    if (result.password_error_key === 'settings.sharedPasswordRequired') { go('password'); return; }
    if (prepareCertificate && props.draft.local_ui_protocol === 'https' && !certificateReady()) { go('prepare'); return; }
    go('review');
  }
  function changePassword(remove = false) {
    if (!passwordActionAvailable()) return;
    setTask(remove ? 'remove' : 'password');
    if (protectedAccess()) { setContinuation(remove ? 'remove' : 'password'); go('guard'); }
    else if (remove) removePassword(); else go('password');
  }
  function removePassword() {
    props.applyAccessMode('local_only'); props.clearStoredLocalUIPassword(); go('review');
  }
  function passwordNext() {
    if (!password().trim()) { fail('settings.sharedPasswordRequired', 'local-ui-password'); return; }
    if (new TextEncoder().encode(password()).length > 72) { fail('settings.passwordTooLong', 'local-ui-password'); return; }
    if (password() !== confirmation()) { fail('accessFlow.passwordMismatch', 'access-password-confirm'); return; }
    // Only the confirmed pair may replace a previously reviewed draft.
    props.updateDraftField('local_ui_password', password());
    continueAccess();
  }
  const validationMessage = () => {
    const key = validation().address_error_key ?? validation().protocol_error_key ?? validation().password_error_key;
    return key ? t(key) : '';
  };
  const blocked = (restart: boolean) => validationMessage()
    || (restart && props.connectionDirty ? t('settings.resolveConnectionDraft') : '')
    || (restart && props.draft.local_ui_protocol === 'https' && !certificateReady() ? t('settings.certificateRestartBlocked') : '');
  const canSave = (restart: boolean) => props.available !== false && !saving() && !blocked(restart)
    && (pending() || (restart && savedPending()));
  async function save(restart: boolean) {
    if (!canSave(restart)) return;
    await props.saveSettings(restart ? { restartRuntime: true, ...(task() === 'enroll' ? { continueTwoFactor: true } : {}) } : undefined);
    if (alive && props.open && !restart && !props.settingsError && !pending()) {
      setNotice('toast.settingsSaved');
      go('overview');
    }
  }
  function SaveAction(p: { restart: boolean }) {
    const active = () => saving() && (props.saveIntent === 'restart') === p.restart;
    const label = () => t(active() ? 'settings.savingSettings' : p.restart ? 'settings.saveAndRestart' : 'settings.saveForNextRestart');
    const Control = () => <Button size="sm" variant={p.restart || !props.runtimeRestartAvailable ? 'default' : 'outline'}
      disabled={!canSave(p.restart)} loading={active()} onClick={() => void save(p.restart)}>
      <Show when={p.restart}><Refresh class="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /></Show>{label()}
    </Button>;
    return <Show when={blocked(p.restart)} fallback={<Control />}>
      <DesktopTooltip content={blocked(p.restart)} placement="top" delay={0} anchorClass="environment-access-blocked-action"
        anchorTabIndex={0} anchorRole="group" anchorAriaLabel={`${label()}: ${blocked(p.restart)}`}><Control /></DesktopTooltip>
    </Show>;
  }
  const identity = createMemo(() => `${props.open}:${props.snapshot.environment_id}`);
  createEffect(on(identity, () => { setPage(props.focusAccess ?? (props.focusTwoFactor ? 'security' : 'overview')); setNotice(undefined); setLocalError(''); clearPasswordStep(); }));
  let focusHandled = false;
  createEffect(() => {
    if (props.focusTwoFactor && security.status() && !focusHandled) {
      focusHandled = true; go('security');
      queueMicrotask(() => root?.querySelector<HTMLButtonElement>('[data-two-factor-setup]')?.focus({ preventScroll: true }));
    }
  });
  createEffect(() => {
    if (page() === 'security' && security.view() !== 'closed') go('factor');
    else if (page() === 'factor' && security.view() === 'closed' && !security.busy()) go('security');
  });
  createEffect(on(() => props.draft, () => {
    if (notice() === 'toast.settingsSaved') setNotice(undefined);
  }, { defer: true }));
  const reviewing = () => page() === 'review' || page() === 'prepare';
  const feedbackError = () => props.settingsError || localError();
  const progress = () => page() === 'overview' && (pending() || savedPending());
  const heading = (title: DesktopTranslationKey, description?: DesktopTranslationKey) => <div class="access-flow-intro">
    <Button size="sm" variant="ghost" class="access-flow-back" title={t('accessFlow.backOverview')} aria-label={t('accessFlow.backOverview')} disabled={saving()} onClick={back}><ArrowLeft class="h-3.5 w-3.5" aria-hidden="true" />{t('common.back')}</Button>
    <h3 tabindex="-1" data-flow-heading>{t(title)}</h3><Show when={description}><p>{t(description!)}</p></Show>
  </div>;
  const steps = () => <ol class="access-flow-steps" aria-label={t('accessFlow.configurationSteps')}>
    <For each={['accessFlow.changeAccess', 'accessFlow.requirements', 'accessFlow.reviewTitle'] as const}>{(key, index) =>
      <li aria-current={(page() === 'access' ? 0 : page() === 'review' ? 2 : 1) === index() ? 'step' : undefined}><span aria-hidden="true">{index() + 1}</span>{t(key)}</li>
    }</For>
  </ol>;
  return <div ref={root} class="access-workflow">
    <Show when={page() === 'factor'}><TwoFactorSettings environmentID={props.snapshot.environment_id} i18n={props.i18n}
      manage={props.security!} configureHTTPS={() => {}} controller={security} onClose={() => { setContinuation(undefined); go('security'); }} /></Show>
    <div class="access-workflow-panel" hidden={page() === 'factor'} inert={page() === 'factor'}>
    <EnvironmentSettingsPanel footer={<>
      <StatusRegion lines={3} class="access-flow-footer-copy access-flow-footer-feedback">
        <Switch fallback={t(reviewing() ? (props.runtimeRestartAvailable ? 'accessFlow.restartHandoff' : 'settings.applyNextStartHelp') : 'accessFlow.overviewHelp')}>
          <Match when={feedbackError()}>
            <div ref={props.settingsErrorRef} tabindex="-1" id="settings-error" role="alert" data-flow-error class="environment-access-save-error">
              <AlertCircle class="h-4 w-4 shrink-0" aria-hidden="true" /><span>{feedbackError()}</span>
            </div>
          </Match>
          <Match when={reviewing() && props.connectionDirty}>
            <div class="environment-settings-draft-notice"><span>{t('settings.resolveConnectionDraft')}</span></div>
          </Match>
          <Match when={progress()}>
            <div class="access-flow-notice"><Clock class="h-4 w-4" aria-hidden="true" /><span>{t(pending() ? 'settings.unsavedChanges' : 'settings.pendingChanges')}</span></div>
          </Match>
          <Match when={notice() && (page() !== 'overview' || notice() === 'toast.settingsSaved')}>
            <p class="access-flow-notice"><Check class="h-4 w-4" aria-hidden="true" />{t(notice()!)}</p>
          </Match>
        </Switch>
      </StatusRegion>
      <div class="environment-access-actions">
        <Button size="sm" variant="ghost" class="environment-access-close" disabled={saving()} onClick={() => page() === 'overview' ? props.cancelSettings() : back()}>{t(page() === 'overview' ? 'common.close' : 'common.cancel')}</Button>
        <Show when={reviewing() && props.connectionDirty}><Button size="sm" variant="outline" disabled={saving()} onClick={props.showConnectionSettings}>{t('settings.goToConnection')}</Button></Show>
        <Show when={page() === 'access'}><Button size="sm" disabled={saving()} onClick={() => continueAccess()}>{t(props.draft.local_ui_protocol === 'http' && protectedAccess() ? 'accessFlow.verifyContinue' : 'accessFlow.checkChanges')}<ChevronRight class="ml-1.5 h-3.5 w-3.5" aria-hidden="true" /></Button></Show>
        <Show when={page() === 'password'}><Button size="sm" type="submit" form="access-password-form">{t('security.continue')}</Button></Show>
        <Show when={page() === 'guard'}><Button size="sm" disabled={security.busy() || !security.status()} onClick={() => beginFactor(security.status()?.recovery_pending ? 'setup' : 'disable')}><StableText reserve={[t('security.setup'), t('accessFlow.verifyContinue')]}>{t(security.status()?.recovery_pending ? 'security.setup' : 'accessFlow.verifyContinue')}</StableText></Button></Show>
        <Show when={page() === 'prepare' && task() !== 'enroll'}><Button size="sm" disabled={saving()} onClick={() => continueAccess(false)}>{t('accessFlow.checkChanges')}</Button></Show>
        <Show when={page() === 'review' || (page() === 'prepare' && task() === 'enroll')}>
          <SaveAction restart={false} /><Show when={props.runtimeRestartAvailable}><SaveAction restart /></Show>
        </Show>
        <Show when={page() === 'certificate' && savedPending() && props.draft.local_ui_protocol === 'https'}><Button size="sm" onClick={() => continueAccess(false)}>{t('accessFlow.checkChanges')}</Button></Show>
        <Show when={page() === 'overview' && pending() && props.resetAccess}><Button size="sm" variant="ghost" disabled={saving()} onClick={() => { props.resetAccess?.(); clearPasswordStep(); }}>{t('settings.discardChanges')}</Button></Show>
        <Show when={page() === 'overview' && (pending() || savedPending())}><Button size="sm" disabled={saving()} onClick={() => { setTask('access'); continueAccess(false); }}>{t('accessFlow.checkChanges')}</Button></Show>
      </div>
    </>}>
      <div class="environment-access-form" inert={saving()}>
        <Show when={page() === 'overview'}>
          {props.connection(target => { setTask('access'); go(target); })}
          <div class="access-flow-summary">
            <section><Globe class="access-flow-icon" aria-hidden="true" /><div><h3>{t('settings.visibilityTitle')}</h3><p>{scope(baseline().network_exposure)} · {props.baselineSnapshot.draft.local_ui_protocol?.toUpperCase() ?? 'HTTP'} · {baseline().bind_port_text}</p><Show when={savedPending()}><p>{t('settings.nextStartLabel')}</p></Show></div><Button size="sm" variant="outline" onClick={() => { setTask('access'); go('access'); }}>{t('accessFlow.changeAccess')}</Button></section>
            <section><Shield class="access-flow-icon" aria-hidden="true" /><div><h3>{t('accessFlow.loginProtection')}</h3><p>{securitySummary()}</p>
              <Show when={notice() && notice() !== 'toast.settingsSaved'}><p role="status">{t(notice()!)}</p></Show>
            </div><Button size="sm" variant="outline" onClick={() => go('security')}>{t('accessFlow.manageProtection')}</Button></section>
            <Show when={props.certificate}><section><FileText class="access-flow-icon" aria-hidden="true" /><div><h3>{t('accessFlow.certificateTitle')}</h3><p>{t(certificateStatus())}</p></div><Button size="sm" variant="outline" onClick={() => go('certificate')}>{t('settings.certificateManage')}</Button></section></Show>
          </div>
        </Show>
        <Show when={page() === 'access'}>
          {heading('accessFlow.changeAccess', 'settings.visibilityDescription')}{steps()}
          <section class="access-flow-block"><h4>{t('settings.visibilityTitle')}</h4>
            <div class="access-flow-options" role="group" aria-label={t('settings.visibilityTitle')}>
              <For each={['local_only', 'shared_local_network'] as const}>{mode => {
                const descriptionID = createUniqueId();
                return <div class="access-flow-option" data-selected={(mode === 'shared_local_network') === access().network_exposure}>
                  <button type="button" aria-label={scope(mode === 'shared_local_network')} aria-describedby={descriptionID}
                    aria-pressed={(mode === 'shared_local_network') === access().network_exposure} onClick={() => props.applyAccessMode(mode)}>
                    <span class="access-flow-radio" aria-hidden="true" /><strong title={scope(mode === 'shared_local_network')}>{scope(mode === 'shared_local_network')}</strong>
                  </button>
                  <p id={descriptionID}>{t(mode === 'shared_local_network' ? 'settings.sharedLocalNetworkDescription' : remote() ? 'settings.environmentOnlyDescription' : 'settings.localOnlyDescription')}</p>
                </div>;
              }}</For>
            </div>
          </section>
          <section class="access-flow-block"><h4>{t('settings.connectionSecurity')}</h4>
            <SegmentedControl size="sm" class="max-w-full flex-wrap" aria-label={t('settings.connectionSecurity')} value={props.draft.local_ui_protocol ?? 'http'}
              options={[{value: 'http', label: t('settings.httpLabel')}, {value: 'https', label: t('settings.httpsLabel')}]}
              onChange={value => props.updateDraftField('local_ui_protocol', value)} />
            <p class="access-flow-help">{t(props.draft.local_ui_protocol === 'https' ? 'settings.httpsHelp' : 'settings.httpNotice')}</p>
            <Show when={props.draft.local_ui_protocol === 'http' && protectedAccess()}><p class="access-flow-notice" role="status"><Shield class="h-4 w-4" aria-hidden="true" />{t('accessFlow.disableFirstHelp')}</p></Show>
          </section>
          <details class="environment-access-advanced" onToggle={event => setAdvancedOpen(event.currentTarget.open)} open={advancedOpen() || access().access_mode === 'custom_exposure' || access().port_mode === 'auto' || Boolean(validation().address_error_key)}>
            <summary><ChevronRight class="h-3.5 w-3.5" aria-hidden="true" />{t('settings.advancedNetwork')}</summary>
            <div class="environment-access-advanced-content access-flow-network">
              <label><span>{t('settings.bindAddressTitle')}</span><Input size="sm" id="local-ui-bind" value={props.draft.local_ui_bind} aria-invalid={Boolean(validation().address_error_key)} onInput={event => props.updateDraftField('local_ui_bind', event.currentTarget.value)} /></label>
              <label><span>{t('settings.portTitle')}</span><Input size="sm" id="local-ui-port" inputMode="numeric" value={access().bind_port_text} disabled={access().port_mode === 'auto'} aria-invalid={Boolean(validation().address_error_key)} aria-describedby="local-ui-bind-error" onInput={event => props.applyAccessFixedPort(event.currentTarget.value)} /></label>
              <Show when={!access().network_exposure}><Checkbox size="sm" checked={access().port_mode === 'auto'} onChange={props.toggleAutoPort} label={t('settings.autoSelectPort')} /></Show>
              <p class="access-flow-help">{t('settings.listenAddressHelp')}</p>
              <Show when={validation().address_error_key}><p id="local-ui-bind-error" class="access-flow-field-error" role="alert">{t(validation().address_error_key!)}</p></Show>
            </div>
          </details>
        </Show>
        <Show when={page() === 'security'}>
          {heading('accessFlow.loginProtection', 'accessFlow.securityHelp')}
          <div class="access-flow-security-settings">
            <section class="access-flow-password-setting" aria-labelledby={passwordTitleID}>
              <div class="access-flow-password-header">
                <div class="access-flow-password-identity">
                  <span class="access-flow-password-icon" aria-hidden="true"><Key size={19} /></span>
                  <div><h3 id={passwordTitleID}>{t('settings.passwordTitle')}</h3><p>{t(props.baselineSnapshot.local_ui_password_configured ? 'settings.passwordSet' : 'settings.noPassword')}</p></div>
                </div>
                <div class="access-flow-password-actions">
                  <Button size="sm" variant="outline" disabled={!passwordActionAvailable()} aria-describedby={passwordTimingID} onClick={() => changePassword()}>{t(passwordActionLabel())}</Button>
                  <Show when={props.baselineSnapshot.local_ui_password_configured}>
                    <Button size="sm" variant="ghost" class="access-flow-password-remove" disabled={!passwordActionAvailable()} aria-describedby={passwordRemovalHelpID} onClick={() => changePassword(true)}>{t('accessFlow.removePassword')}</Button>
                  </Show>
                </div>
              </div>
              <div class="access-flow-password-guidance">
                <p id={passwordTimingID}>{t('settings.applyNextStartHelp')}</p>
                <Show when={props.baselineSnapshot.local_ui_password_configured}><p id={passwordRemovalHelpID}>{t('accessFlow.removePasswordHelp')}</p></Show>
              </div>
            </section>
            <Show when={props.security}><TwoFactorSettings environmentID={props.snapshot.environment_id} i18n={props.i18n} manage={props.security!}
              configureHTTPS={() => {}} controller={security} />
            </Show>
          </div>
        </Show>
        <Show when={page() === 'guard'}>
          {heading('accessFlow.disableFirst', 'accessFlow.disableFirstHelp')}{steps()}
          <div class="access-flow-card"><ol class="access-flow-plan"><li>{t('security.ownerHelp')}</li><li>{t('security.disable')}</li><li>{t(continuation() === 'http' ? 'accessFlow.changeAccess' : continuation() === 'remove' ? 'accessFlow.removePassword' : passwordActionLabel())}</li></ol></div>
          <p class="access-flow-notice"><AlertCircle class="h-4 w-4" aria-hidden="true" />{t(security.status()?.recovery_pending ? 'accessFlow.recoverFirst' : 'accessFlow.securityImmediate')}</p>
        </Show>
        <Show when={page() === 'password'}>
          {heading(task() === 'password' ? passwordActionLabel() : 'security.newPassword', 'accessFlow.passwordHelp')}{steps()}
          <form id="access-password-form" class="access-flow-password" onSubmit={event => { event.preventDefault(); passwordNext(); }}>
            <label><span>{t('security.newPassword')}</span><Input id="local-ui-password" type="password" autocomplete="new-password" value={password()} aria-invalid={Boolean(localError())} aria-describedby={localError() ? 'settings-error' : undefined} onInput={event => { setPassword(event.currentTarget.value); setLocalError(''); }} /></label>
            <label><span>{t('security.confirmPassword')}</span><Input id="access-password-confirm" type="password" autocomplete="new-password" value={confirmation()} aria-invalid={Boolean(localError())} aria-describedby={localError() ? 'settings-error' : undefined} onInput={event => { setConfirmation(event.currentTarget.value); setLocalError(''); }} /></label>
          </form>
        </Show>
        <Show when={page() === 'prepare' || page() === 'certificate'}>
          {heading(page() === 'certificate' ? 'accessFlow.certificateTitle' : 'security.httpsTitle', page() === 'certificate' ? 'settings.certificateImmediateHelp' : 'accessFlow.httpsHandoff')}
          <Show when={page() === 'prepare'}>{steps()}</Show>
        </Show>
        <div hidden={page() !== 'prepare' && page() !== 'certificate'} inert={page() !== 'prepare' && page() !== 'certificate'}>
          <Show when={props.open && props.certificate}><LocalCertificateSettings available={props.available} environmentID={props.snapshot.environment_id} i18n={props.i18n} manage={props.certificate!} remote={remote()} onReadiness={setCertificateReady} onStatus={setCertificateStatus} copyText={props.copyEnvironmentValue} /></Show>
        </div>
        <Show when={page() === 'prepare' && validation().password_error_key === 'settings.sharedPasswordRequired'}><div class="access-flow-notice"><span>{t('settings.sharedPasswordRequired')}</span><Button size="sm" onClick={() => go('password')}>{t('security.newPassword')}</Button></div></Show>
        <Show when={page() === 'review'}>
          {heading('accessFlow.reviewTitle', 'accessFlow.reviewHelp')}{steps()}
          <dl class="access-flow-review">
            <div><dt>{t('settings.visibilityTitle')}</dt><dd>{scope(access().network_exposure)}</dd></div>
            <div><dt>{t('settings.connectionSecurity')}</dt><dd>{props.draft.local_ui_protocol?.toUpperCase() ?? 'HTTP'}</dd></div>
            <div><dt>{t('settings.bindAddressTitle')}</dt><dd><code>{props.draft.local_ui_bind}</code></dd></div>
            <div><dt>{t('settings.passwordTitle')}</dt><dd>{t(props.draft.local_ui_password_mode === 'clear' ? 'settings.clearOnSave' : props.draft.local_ui_password_mode === 'replace' ? 'settings.updateOnSave' : props.baselineSnapshot.local_ui_password_configured ? 'settings.passwordSet' : 'settings.noPassword')}</dd></div>
            <div><dt>{t('security.title')}</dt><dd>{securitySummary(true)}</dd></div>
          </dl>
          <Show when={task() === 'remove'}><p class="access-flow-notice">{t('accessFlow.removePasswordHelp')}</p></Show>
          <Show when={blocked(true)}><p class="access-flow-notice" role="status"><AlertCircle class="h-4 w-4" aria-hidden="true" /><span>{blocked(true)}</span><Show when={props.draft.local_ui_protocol === 'https' && !certificateReady()}><Button size="sm" variant="outline" onClick={() => go('prepare')}>{t('security.configureHTTPS')}</Button></Show></p></Show>
          <Button size="sm" variant="ghost" onClick={() => go(task() === 'password' ? 'password' : 'access')}>{t('accessFlow.editAgain')}</Button>
        </Show>
      </div>
    </EnvironmentSettingsPanel>
    </div>
  </div>;
}
