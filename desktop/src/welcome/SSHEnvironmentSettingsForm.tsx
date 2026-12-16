import { FeedbackIndicator, Button, Input, SettingsList, Switch, Select } from '@floegence/floe-webapp-core/ui';
import { SettingsSelect } from '../../../internal/settings_ui/src/SettingsSelect';
import { EnvironmentSettingsPanel, EnvironmentSettingsReveal } from './EnvironmentSettingsDialog';
import { Show, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, type JSX } from 'solid-js';
import { ChevronRight } from '@floegence/floe-webapp-core/icons';
import type { DesktopSSHConfigHost } from '../shared/desktopSSHConfig';
import { DEFAULT_DESKTOP_SSH_CONNECT_TIMEOUT_SECONDS, type DesktopSSHBootstrapStrategy } from '../shared/desktopSSH';
import type { DesktopI18n } from '../shared/i18n';
import { SSHDestinationCombobox } from './SSHDestinationCombobox';
import { DesktopActionPopover } from './DesktopActionPopover';
import {
  sshEnvironmentRootIsDefault,
  sshEnvironmentSettingsDirty,
  type SSHConnectionDialogState,
} from './sshEnvironmentSettingsState';

export type SSHEnvironmentSettingsFormProps = Readonly<{
  open: boolean;
  active?: boolean;
  i18n: DesktopI18n;
  state: SSHConnectionDialogState;
  baseline: SSHConnectionDialogState;
  saveBlocked?: boolean;
  beforeFields?: JSX.Element;
  discard?: JSX.Element;
  sshConfigHosts: readonly DesktopSSHConfigHost[];
  sshConfigHostsLoading: boolean;
  sshConfigHostsLoadError: boolean;
  fieldErrors: Partial<Record<string, string>>;
  error: string;
  saving: boolean;
  updateField: (
    name:
      | 'label'
      | 'ssh_destination'
      | 'ssh_port'
      | 'auth_mode'
      | 'ssh_password'
      | 'runtime_root'
      | 'release_base_url'
      | 'connect_timeout_seconds',
    value: string,
  ) => void;
  toggleAutoRuntimeProbe: (enabled: boolean) => void;
  switchBootstrapStrategy: (strategy: DesktopSSHBootstrapStrategy) => void;
  removeSSHPassword: () => void;
  refreshSSHConfigHosts: () => void;
  onClose: () => void;
  onSave: () => Promise<void>;
}>;

export function SSHEnvironmentSettingsForm(props: SSHEnvironmentSettingsFormProps) {
  const advancedSummaryID = createUniqueId();
  const baseline = () => props.baseline;
  const [advanced, setAdvanced] = createSignal(false);
  const [helpOpen, setHelpOpen] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  let form: HTMLDivElement | undefined;
  let focusFrame = 0;
  const busy = () => submitting() || props.saving;
  const dirty = createMemo(() => sshEnvironmentSettingsDirty(baseline(), props.state));
  const t = (key: Parameters<DesktopI18n['t']>[0], params?: Parameters<DesktopI18n['t']>[1]) =>
    props.i18n.t(key, params);
  const strategyLabel = () => {
    switch (props.state.bootstrap_strategy) {
      case 'desktop_upload':
        return t('connectionDialog.desktopUpload');
      case 'remote_install':
        return t('connectionDialog.remoteDownloadInstall');
      default:
        return t('connectionDialog.automatic');
    }
  };
  const summary = () =>
    [
      strategyLabel(),
      t(
        sshEnvironmentRootIsDefault(props.state.runtime_root)
          ? 'sshSettings.defaultDirectory'
          : 'sshSettings.customDirectory',
      ),
      props.state.release_base_url.trim() ? t('connectionDialog.customMirror') : 'GitHub Releases',
      t('sshSettings.secondsValue', {
        seconds: props.state.connect_timeout_seconds.trim() || DEFAULT_DESKTOP_SSH_CONNECT_TIMEOUT_SECONDS,
      }),
    ].join(' · ');

  const identity = createMemo(() => props.open ? props.state.environment_id : null);
  createEffect(
    on(identity, () => {
      if (!props.open) return;
      setAdvanced(false);
      setHelpOpen(false);
    }),
  );

  function focusAfterLayout(callback: () => void) {
    cancelAnimationFrame(focusFrame);
    focusFrame = requestAnimationFrame(callback);
  }
  onCleanup(() => cancelAnimationFrame(focusFrame));

  function scrollFocusedErrorIntoView() {
    form?.querySelector<HTMLElement>('[aria-invalid="true"]:focus')
      ?.closest('.ssh-settings-field')?.scrollIntoView({ block: 'nearest' });
  }

  function revealErrors() {
    const fields = Object.keys(props.fieldErrors).filter((key) => !!props.fieldErrors[key]);
    if (!fields.length) return;
    if (fields.some((key) => ['runtime_root', 'release_base_url', 'connect_timeout_seconds'].includes(key)))
      setAdvanced(true);
    focusAfterLayout(() => {
      const first = form?.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.focus();
      scrollFocusedErrorIntoView();
    });
  }

  function requestClose() {
    if (props.open) props.onClose();
  }
  async function save() {
    if (!props.open || props.saveBlocked || busy() || !dirty()) return;
    const openingBaseline = baseline();
    setSubmitting(true);
    try {
      await props.onSave();
      if (props.open && baseline() === openingBaseline) revealErrors();
    } finally {
      setSubmitting(false);
    }
  }
  function handleKeyDown(event: KeyboardEvent) {
    if (!event.defaultPrevented && !event.isComposing && event.key === 'Escape' && helpOpen()) {
      event.preventDefault();
      event.stopPropagation();
      setHelpOpen(false);
      return;
    }
    if (event.defaultPrevented || event.isComposing || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey))
      return;
    if (
      event.target instanceof Element &&
      (event.target.closest('select') || event.target.getAttribute('aria-expanded') === 'true')
    )
      return;
    event.preventDefault();
    void save();
  }

  let saveButton: HTMLButtonElement | undefined;

  return (
    <EnvironmentSettingsPanel
      onKeyDown={handleKeyDown}
      footer={
        <>
          <FeedbackIndicator label={t('sshSettings.title')} closeLabel={t('common.close')} restoreFocus={() => saveButton} entries={props.error ? [{ id: 'save', severity: 'error', summary: props.error }] : []} />
          {props.discard}
          <Button variant="ghost" onClick={requestClose}>
            {t('common.cancel')}
          </Button>
          <Button ref={saveButton} disabled={props.saveBlocked || !dirty() || busy()} loading={busy()} onClick={() => void save()}>
            {t('sshSettings.saveChanges')}
          </Button>
        </>
      }
    >
      <div ref={form} class="ssh-settings-form" inert={!props.open || busy()}>
        {props.beforeFields}
        <SettingsList class="ssh-settings-fields">
          <SSHSettingsFields {...props} section="name" />
        </SettingsList>

        <section class="ssh-settings-section" aria-labelledby="ssh-settings-connection-heading">
          <div class="ssh-settings-section-heading">
            <h3 id="ssh-settings-connection-heading">{t('sshSettings.connection')}</h3>
            <DesktopActionPopover
              open={helpOpen()}
              onOpenChange={setHelpOpen}
              popoverAriaLabel={t('sshSettings.connectionHelp')}
              class="ssh-settings-help-popover"
              content={<p>{t('connectionDialog.sshEnvironmentNotice')}</p>}
            >
              <Button size="sm" variant="ghost"
                class="ssh-settings-help-link"
                type="button"
                aria-expanded={helpOpen()}
                onClick={() => setHelpOpen(!helpOpen())}
              >
                {t('sshSettings.connectionHelp')}
              </Button>
            </DesktopActionPopover>
          </div>
          <SettingsList class="ssh-settings-fields">
            <SSHSettingsFields {...props} section="connection" saving={busy()} />
          </SettingsList>
        </section>

        <section class="ssh-settings-section">
          <h3>{t('connectionDialog.statusDetection')}</h3>
          <SettingsList class="ssh-settings-fields">
        <div class="ssh-settings-probe">
          <div>
            <label for="ssh-settings-probe">{t('connectionDialog.autoStatusDetection')}</label>
            <p id="ssh-settings-probe-help" class="ssh-settings-help">
              {t('sshSettings.probeHelp')}
            </p>
          </div>
          <Switch
            id="ssh-settings-probe"
            checked={props.state.auto_runtime_probe_enabled}
            onChange={props.toggleAutoRuntimeProbe}
            aria-label={t('connectionDialog.autoStatusDetection')}
            aria-describedby="ssh-settings-probe-help"
          />
        </div>
          </SettingsList>
        </section>

        <section class="ssh-settings-advanced" onTransitionEnd={(event) => {
          if (event.propertyName !== 'grid-template-rows' || !advanced()) return;
          // Validation focuses immediately; expanding content can outgrow that first scroll position.
          scrollFocusedErrorIntoView();
        }}>
          <div class="ssh-settings-disclosure-heading">
            <Button size="sm" variant="ghost"
              type="button"
              class="ssh-settings-disclosure"
              aria-expanded={advanced()}
              aria-controls="ssh-settings-advanced-fields"
              aria-describedby={advancedSummaryID}
              onClick={() => setAdvanced(!advanced())}
            >
              <ChevronRight class="ssh-settings-chevron" classList={{ 'ssh-settings-chevron--open': advanced() }} />
              <span class="ssh-settings-disclosure-title">{t('sshSettings.advanced')}</span>
            </Button>
            <p id={advancedSummaryID} class="ssh-settings-help ssh-settings-summary">{summary()}</p>
          </div>
          <EnvironmentSettingsReveal open={advanced()}>
            <SettingsList id="ssh-settings-advanced-fields" class="ssh-settings-fields ssh-settings-advanced-fields">
              <SSHSettingsFields {...props} section="advanced" />
            </SettingsList>
          </EnvironmentSettingsReveal>
        </section>
      </div>
    </EnvironmentSettingsPanel>
  );
}

type SSHSettingsFieldsProps = Pick<SSHEnvironmentSettingsFormProps,
  'i18n' | 'state' | 'fieldErrors' | 'updateField' | 'sshConfigHosts' | 'sshConfigHostsLoading' |
  'sshConfigHostsLoadError' | 'refreshSSHConfigHosts' | 'switchBootstrapStrategy' | 'removeSSHPassword' |
  'open' | 'active' | 'saving'> & { section: 'name' | 'connection' | 'advanced' };

/** The editor and creation dialog place the same SSH controls in different groups. */
export function SSHSettingsFields(props: SSHSettingsFieldsProps) {
  const creating = props.state.mode === 'create';
  const t = (key: Parameters<DesktopI18n['t']>[0]) => props.i18n.t(key);
  function Field(field: { name: string; label: string; children: JSX.Element; help?: string }) {
    return (
      <div class="ssh-settings-field" data-field={field.name} classList={{ 'ssh-settings-field--invalid': !!props.fieldErrors[field.name] }}>
        <div class="ssh-settings-field-label">
          <label for={`ssh-settings-${field.name}`}>{field.label}</label>
          <Show when={field.help}>
            <p id={`ssh-settings-${field.name}-help`} class="ssh-settings-help">{field.help}</p>
          </Show>
        </div>
        <div class="ssh-settings-field-control">
          {field.children}
          <Show when={props.fieldErrors[field.name]}><p id={`ssh-settings-${field.name}-error`} class="ssh-settings-error" role="alert">{props.fieldErrors[field.name]}</p></Show>
        </div>
      </div>
    );
  }
  const inputA11y = (name: string, hasHelp = false) => ({
    'aria-invalid': props.fieldErrors[name] ? (true as const) : undefined,
    'aria-describedby':
      [hasHelp ? `ssh-settings-${name}-help` : '', props.fieldErrors[name] ? `ssh-settings-${name}-error` : '']
        .filter(Boolean)
        .join(' ') || undefined,
  });

  if (props.section === 'name') return (
    <Field name="label" label={t('connectionDialog.name')} help={t('sshSettings.nameHelp')}>
      <Input
        id="ssh-settings-label"
        data-floe-autofocus
        value={props.state.label}
        {...inputA11y('label', true)}
        onInput={(event) => props.updateField('label', event.currentTarget.value)}
      />
    </Field>
  );
  if (props.section === 'connection') return (
    <>
      <Field name="ssh_destination" label={t('connectionDialog.sshDestination')} help={creating ? undefined : t('sshSettings.destinationHelp')}>
        <SSHDestinationCombobox
          i18n={props.i18n}
          inputID="ssh-settings-ssh_destination"
          value={props.state.ssh_destination}
          hosts={props.sshConfigHosts}
          loading={props.sshConfigHostsLoading}
          loadError={props.sshConfigHostsLoadError}
          autofocus={false}
          focusOnDialogOpen={creating}
          {...inputA11y('ssh_destination', !creating)}
          onInput={(value) => props.updateField('ssh_destination', value)}
          onSelectHost={(host) => {
            props.updateField('ssh_destination', host.alias);
            props.updateField('ssh_port', host.port == null ? '' : String(host.port));
          }}
          onRetry={props.refreshSSHConfigHosts}
        />
      </Field>
      <Field name="ssh_port" label={t('settings.portLabel')}>
        <Input
          id="ssh-settings-ssh_port"
          value={props.state.ssh_port}
          placeholder="22"
          inputMode="numeric"
          {...inputA11y('ssh_port')}
          onInput={(event) => props.updateField('ssh_port', event.currentTarget.value.replace(/\D/g, ''))}
        />
      </Field>
      <div class="ssh-settings-field ssh-settings-auth">
        <div class="ssh-settings-field-label">
          <span id="ssh-settings-auth-label">{t('connectionDialog.authentication')}</span>
          <Show when={!creating && props.state.auth_mode === 'key_agent'}><p class="ssh-settings-help">{t('sshSettings.keyHelp')}</p></Show>
        </div>
        <div class="ssh-settings-field-control">
          <SettingsSelect
            id="ssh-settings-auth_mode"
            section="connection"
            resource={props.state.environment_id}
            active={props.open && props.active !== false && !props.saving}
            value={props.state.auth_mode}
            onChange={(value) => props.updateField('auth_mode', value)}
            ariaLabelledBy="ssh-settings-auth-label"
            options={[
              { value: 'key_agent', label: t('sshSettings.keyAgent') },
              { value: 'password', label: t('sshSettings.password') },
            ]}
          />
        </div>
      </div>
      <Show when={props.state.auth_mode === 'password'}>
        <Field
          name="ssh_password"
          label={t('connectionDialog.localSshPassword')}
          help={t('sshSettings.passwordHelp')}
        >
          <Input
            id="ssh-settings-ssh_password"
            type="password"
            autocomplete="new-password"
            value={props.state.ssh_password}
            placeholder={
              props.state.ssh_password_configured
                ? t('connectionDialog.replaceStoredPasswordPlaceholder')
                : t('connectionDialog.optionalSavedPasswordPlaceholder')
            }
            {...inputA11y('ssh_password', true)}
            onInput={(event) => props.updateField('ssh_password', event.currentTarget.value)}
          />
          <Show when={props.state.ssh_password_configured && props.state.ssh_password_mode === 'keep'}>
            <p class="ssh-settings-help">{t('sshSettings.passwordSaved')}</p>
          </Show>
          <Show when={props.state.ssh_password_configured && props.state.ssh_password_mode !== 'clear'}>
            <Button size="sm" variant="ghost" type="button" class="ssh-settings-help-link" onClick={props.removeSSHPassword}>
              {t('settings.removeStoredPassword')}
            </Button>
          </Show>
          <Show when={props.state.ssh_password_mode === 'clear'}>
            <p class="ssh-settings-help" role="status">
              {t('connectionDialog.storedSshPasswordWillBeRemoved')}
            </p>
          </Show>
        </Field>
      </Show>
    </>
  );
  return (
    <>
      <Field
        name="bootstrap_strategy"
        label={t('sshSettings.delivery')}
        help={t(
          props.state.bootstrap_strategy === 'desktop_upload'
            ? 'sshSettings.uploadHelp'
            : props.state.bootstrap_strategy === 'remote_install'
              ? 'sshSettings.remoteHelp'
              : 'connectionDialog.bootstrapHelp',
        )}
      >
        <Select
          id="ssh-settings-bootstrap_strategy"
          value={props.state.bootstrap_strategy}
          onChange={value => props.switchBootstrapStrategy(value as DesktopSSHBootstrapStrategy)}
          options={(['auto', 'desktop_upload', 'remote_install'] as const).map(strategy => ({
            value: strategy,
            label: t(strategy === 'auto' ? 'connectionDialog.automatic'
              : strategy === 'desktop_upload' ? 'connectionDialog.desktopUpload' : 'connectionDialog.remoteDownloadInstall'),
          }))}
        />
      </Field>
      <Field name="runtime_root" label={t('sshSettings.directory')} help={t('sshSettings.rootHelp')}>
        <Input
          id="ssh-settings-runtime_root"
          value={props.state.runtime_root}
          placeholder="$HOME/.redeven"
          spellcheck={false}
          {...inputA11y('runtime_root', true)}
          onInput={(event) => props.updateField('runtime_root', event.currentTarget.value)}
        />
      </Field>
      <Field
        name="release_base_url"
        label={t('sshSettings.releaseSource')}
        help={t('sshSettings.releaseHelp')}
      >
        <Input
          id="ssh-settings-release_base_url"
          value={props.state.release_base_url}
          placeholder="https://github.com/floegence/redeven/releases"
          spellcheck={false}
          {...inputA11y('release_base_url', true)}
          onInput={(event) => props.updateField('release_base_url', event.currentTarget.value)}
        />
      </Field>
      <Field name="connect_timeout_seconds" label={t('connectionDialog.connectTimeoutShort')}>
        <div class="ssh-settings-timeout">
          <Input
            id="ssh-settings-connect_timeout_seconds"
            value={props.state.connect_timeout_seconds}
            placeholder={String(DEFAULT_DESKTOP_SSH_CONNECT_TIMEOUT_SECONDS)}
            inputMode="decimal"
            {...inputA11y('connect_timeout_seconds')}
            onInput={(event) => props.updateField('connect_timeout_seconds', event.currentTarget.value)}
          />
          <span class="ssh-settings-help">{t('sshSettings.secondsUnit')}</span>
        </div>
      </Field>
    </>
  );
}
