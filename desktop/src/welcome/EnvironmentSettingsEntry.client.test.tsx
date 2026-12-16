import { controlText } from '../testSupport/controlText';
import { openTargetFeedback } from '../testSupport/openTargetFeedback';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'solid-js/web';
import { DesktopWelcomeShell, type DesktopWelcomeRuntime } from './App';
import { buildDesktopWelcomeSnapshot } from '../main/desktopWelcomeState';
import { buildDesktopSettingsSurfaceSnapshot } from '../main/settingsPageContent';
import { testDesktopPreferences, testCloudEnvironment } from '../testSupport/desktopTestHelpers';
import { desktopRuntimeTargetID } from '../shared/desktopRuntimePlacement';
import type { DesktopWelcomeSnapshot, DesktopLauncherActionRequest, DesktopLauncherActionResult, DesktopEnvironmentEntry, DesktopLauncherActionProgress } from '../shared/desktopLauncherIPC';
import type { DesktopSettingsResult } from '../shared/settingsIPC';
import { runtimeLifecycleProgress } from '../shared/desktopRuntimeLifecycleProgress';
import { openConnectionProgress } from '../shared/desktopOpenConnectionProgress';
import { mixedEnvironmentFixture } from '../testSupport/mixedEnvironmentFixture';
import { buildSSHDesktopTarget } from '../main/desktopTarget';
import { DesktopWelcomeRuntimeHealthStore, desktopWelcomeOnlineRuntimeHealth, type DesktopWelcomeRuntimeHealthProbeResult, type DesktopWelcomeRuntimeHealthTarget } from '../main/desktopWelcomeRuntimeHealth';

const disposers: Array<() => void> = [];
const settle = () => new Promise(resolve => setTimeout(resolve, 40));
function button(label: string) {
  const find = () => [...document.querySelectorAll<HTMLElement>('button, [role=tab]')].find(el => !el.closest('[hidden], [aria-hidden="true"]') && (controlText(el) === label || el.getAttribute('aria-label') === label || el.title === label));
  if (!find() && ['Save and restart', 'Save for next restart'].includes(label)) button('Review changes').click();
  if (!find() && label === 'Configure HTTPS') button('Manage protection').click();
  const found = find();
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}
const hostAccess = { kind: 'ssh_host' as const, ssh: { ssh_destination: 'fixture-host', ssh_port: 22, auth_mode: 'key_agent' as const, connect_timeout_seconds: 10 } };
const placement = { kind: 'host_process' as const, runtime_root: '/srv/redeven', bootstrap_strategy: 'auto' as const, release_base_url: '' };
const id = desktopRuntimeTargetID(hostAccess, placement);
const success: DesktopSettingsResult = { ok: true, snapshot: buildDesktopSettingsSurfaceSnapshot('environment_settings', {
  local_ui_bind: 'localhost:23998', local_ui_protocol: 'http', local_ui_password: '', local_ui_password_mode: 'keep', auto_runtime_probe_enabled: true,
}, { environment_id: id, environment_label: 'Fixture SSH', environment_kind: 'runtime_target', runtime_connection: { host_access: hostAccess, placement } }) };
async function mount(load: (request: { environment_id: string }) => Promise<DesktopSettingsResult>, action?: (request: DesktopLauncherActionRequest) => Promise<DesktopLauncherActionResult>, initialSnapshot?: DesktopWelcomeSnapshot) {
  document.documentElement.style.setProperty('--redeven-desktop-titlebar-height', '40px');
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key), clear: () => storage.clear() });
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  const cloud = testCloudEnvironment('https://provider.example.invalid', 'cloud-fixture');
  let snapshot = buildDesktopWelcomeSnapshot({ preferences: testDesktopPreferences({
    cloud_environments: [cloud],
    saved_runtime_targets: [{ schema_version: 2, id, label: 'Fixture SSH', host_access: hostAccess, placement,
      pinned: false, auto_runtime_probe_enabled: true, ssh_password: '', ssh_password_configured: false,
      created_at_ms: 1, updated_at_ms: 1, last_used_at_ms: 1 }],
  }) });
  const other = { ...structuredClone(snapshot.environments.find(entry => entry.id === id)!),
    id: 'runtime:other', label: 'Other SSH', registration_ref: { kind: 'runtime_target' as const, id: 'runtime:other' as never } };
  snapshot = initialSnapshot ?? { ...snapshot, environments: [...snapshot.environments, other] };
  let receive: ((value: DesktopWelcomeSnapshot) => void) | undefined;
  const performAction = vi.fn<(request: DesktopLauncherActionRequest) => Promise<DesktopLauncherActionResult>>(action ?? (async () => ({ ok: true, outcome: 'saved_environment', environment_id: id })));
  const settings = { load: vi.fn(load), save: vi.fn(async () => success), cancel: vi.fn(),
    requestRuntimeFlower: vi.fn(async () => ({ ok: false, error: { message: 'Fixture has no Flower runtime' } })),
  } as unknown as DesktopWelcomeRuntime['settings'];
  const host = document.createElement('div'); document.body.append(host);
  disposers.push(render(() => <DesktopWelcomeShell snapshot={snapshot} runtime={{
    launcher: { getSnapshot: async () => snapshot, performAction, subscribeSnapshot: listener => { receive = listener; return () => {}; }, getSSHConfigHosts: async () => [] }, settings,
  }} />, host));
  await settle();
  return { settings, performAction, cloud, get snapshot() { return snapshot; }, publish: (value: DesktopWelcomeSnapshot) => { snapshot = value; receive?.(value); } };
}
afterEach(() => { for (const dispose of disposers.splice(0)) dispose(); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('environment card settings entry', () => {
  it('keeps new SSH authentication usable outside the settings host', async () => {
    const h = await mount(async () => success);
    button('New').click(); await settle();
    const ssh = [...document.querySelectorAll<HTMLButtonElement>('[role=radio]')].find(control => controlText(control) === 'SSH Host');
    ssh!.click(); await settle();
    const authentication = document.querySelector<HTMLButtonElement>('#ssh-settings-auth_mode')!;
    expect(authentication.disabled).toBe(false);
    authentication.click(); await settle();
    [...document.querySelectorAll<HTMLElement>('[role=option]')].find(option => option.textContent?.trim() === 'Password')!.click();
    await settle();
    expect(document.querySelector('#ssh-settings-ssh_password')).not.toBeNull();
    expect(h.performAction).not.toHaveBeenCalled();
  });
  it('transitions from credential recovery to the live launcher after explicit migration', async () => {
    const normal = buildDesktopWelcomeSnapshot({ preferences: testDesktopPreferences({}) });
    const h = await mount(async () => success, undefined, {
      ...normal, credential_recovery: { can_migrate: true, failed: false },
    });
    expect(document.querySelector('[data-redeven-credential-recovery]')).not.toBeNull();
    expect(h.performAction).not.toHaveBeenCalled();
    button('Migrate saved credentials').click();
    await settle();
    expect(h.performAction).toHaveBeenCalledWith({ kind: 'migrate_development_credentials' });
    h.publish(normal);
    await settle();
    expect(document.querySelector('[data-redeven-credential-recovery]')).toBeNull();
    expect(document.body.textContent).toContain('Local Environment');
    h.publish({ ...normal, environments: normal.environments.map(entry => ({ ...entry, label: 'Restored local environment' })) });
    await settle();
    expect(document.body.textContent).toContain('Restored local environment');
  });

  it('protects the original draft when another environment is selected from settings', async () => {
    const h = await mount(async () => success);
    button('Settings for Fixture SSH').click(); await settle();
    input('ssh-settings-label', 'Unsubmitted draft');
    const parent = () => document.querySelector<HTMLButtonElement>('[data-settings-parent]')!.click();
    const other = () => [...document.querySelectorAll<HTMLButtonElement>('.environment-settings-list button')]
      .find(row => row.textContent?.includes('Other SSH'))!.click();
    parent(); await settle();
    expect(document.querySelector('.environment-settings-list')?.textContent).toContain('Unsaved changes');
    other(); await settle(); button('Continue editing').click(); await settle();
    expect((document.getElementById('ssh-settings-label') as HTMLInputElement).value).toBe('Unsubmitted draft');
    parent(); await settle(); other(); await settle(); button('Discard and switch').click(); await settle();
    expect((document.getElementById('ssh-settings-label') as HTMLInputElement).value).toBe('Other SSH');
    expect(h.settings.save).not.toHaveBeenCalled(); expect(h.performAction).not.toHaveBeenCalled();
  });
  it('distinguishes duplicate names and marks a single-route Gateway read-only', async () => {
    const h = await mount(async () => success);
    const first = h.snapshot.environments.find(entry => entry.id === id)!;
    const other = { ...first, id: 'other', can_edit: false, gateway_label: 'North Gateway', kind: 'gateway_environment' as const };
    h.publish({ ...h.snapshot, environments: [first, other] });
    button('Settings').click(); await settle();
    document.querySelectorAll<HTMLButtonElement>('.floe-settings-navigation__item')[1].click(); await settle();
    const rows = [...document.querySelectorAll<HTMLButtonElement>('.environment-settings-list button')];
    expect(rows).toHaveLength(2);
    expect(rows[0].getAttribute('aria-label')).not.toBe(rows[1].getAttribute('aria-label'));
    expect(rows[1].textContent).toContain('North Gateway');
    expect(rows[1].disabled).toBe(true);
    h.publish({ ...h.snapshot, environments: [] }); await settle();
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('New Environment');
  });
  it('explains the captured runtime state across the three Flower categories', async () => {
    const h = await mount(async () => success);
    button('Settings').click(); await settle();
    for (const label of ['Models & permissions', 'Browser and desktop', 'Extensions']) {
      button(label).click(); await settle();
      const feedback = document.querySelector('[data-settings-content]:not([hidden]) [data-settings-runtime-feedback]');
      expect(feedback?.textContent).toContain('Local Environment');
      expect(feedback?.textContent).not.toContain('registration');
      expect(feedback?.querySelector('button')).not.toBeNull();
    }
    const status = () => document.querySelector('[data-settings-content]:not([hidden]) [data-settings-runtime-feedback]');
    const initial = h.snapshot;
    h.publish({ ...initial, default_flower_runtime_target_id: id }); await settle();
    expect(status()?.textContent).toContain('Flower now uses a different environment');
    h.publish({ ...initial, environments: initial.environments.filter(entry => entry.kind !== 'local_environment') }); await settle();
    expect(status()?.textContent).toContain('no longer available');
    status()?.querySelector('button')!.click(); await settle();
    expect(document.querySelector('[data-settings-content]:not([hidden]) [data-environment-settings-list]')).not.toBeNull();
    expect(h.performAction).not.toHaveBeenCalled();
  });
  it('retains a dirty settings opening across permission loss until explicit revalidation', async () => {
    const h = await mount(async () => success);
    button('Settings for Fixture SSH').click(); await settle();
    const dialog = document.querySelector('[role=dialog]');
    input('ssh-settings-label', 'Unsubmitted draft');
    const name = document.getElementById('ssh-settings-label');
    const original = h.snapshot;
    h.publish({ ...original, environments: original.environments.map(entry => entry.id === id ? { ...entry, can_edit: false } : entry) }); await settle();
    h.publish(original); await settle();
    expect(document.querySelector('[role=dialog]')).toBe(dialog);
    expect(document.getElementById('ssh-settings-label')).toBe(name);
    expect((name as HTMLInputElement).value).toBe('Unsubmitted draft');
    expect((button('Save changes') as HTMLButtonElement).disabled).toBe(true);
    expect(dialog?.textContent).not.toContain('Save or discard your access changes');
    openTargetFeedback(document.querySelector('[role=dialog]')!);
    button('Verify current target').click(); await settle();
    expect((button('Save changes') as HTMLButtonElement).disabled).toBe(false);
    expect((name as HTMLInputElement).value).toBe('Unsubmitted draft');
  });
  it.each([true, false])('keeps one window and connection drafts when access load succeeds=%s', async ok => {
    const h = await mount(async () => ok ? success : { ok: false, error: 'SSH connection refused' });
    button('Settings for Fixture SSH').click(); await settle();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(h.settings.load).not.toHaveBeenCalled();
    const name = document.getElementById('ssh-settings-label') as HTMLInputElement;
    name.value = 'Unsaved name'; name.dispatchEvent(new Event('input', { bubbles: true }));
    button('Access & security').click(); await settle();
    expect(document.querySelector('[role="dialog"]')).toBe(dialog);
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(h.settings.load).toHaveBeenCalledWith({ environment_id: id, dialog_token: expect.any(Number) });
    if (!ok) expect(dialog?.textContent).toContain('SSH connection refused');
    button('Connection').click(); await settle();
    expect(document.getElementById('ssh-settings-label')).toBe(name);
    expect(name.value).toBe('Unsaved name');
    expect(h.performAction).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'open_environment_settings' }));
  });
  it.each([401, 403])('explains denied access %s, retains diagnostics for Copy, and retries in the same window', async status => {
    const diagnostic = `Runtime control returned HTTP ${status}: Desktop-only Local UI bridge; open this Environment from Desktop`;
    const load = vi.fn().mockResolvedValueOnce({ ok: false, error: diagnostic, code: 'RUNTIME_CONTROL_HTTP_ERROR', status_code: status }).mockResolvedValue(success);
    await mount(load);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText }, userAgent: navigator.userAgent });
    button('Settings for Fixture SSH').click(); await settle();
    input('ssh-settings-label', 'Retained draft');
    const dialog = document.querySelector('[role="dialog"]');
    button('Access & security').click(); await settle();
    expect(dialog?.textContent).toContain('The environment did not authorize Desktop to manage these settings.');
    expect(dialog?.textContent).not.toContain('open this Environment from Desktop');
    button('Copy').click(); await settle();
    expect(writeText).toHaveBeenCalledWith(`RUNTIME_CONTROL_HTTP_ERROR: ${diagnostic}`);
    button('Retry').click(); await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role="dialog"]')).toBe(dialog);
    expect(dialog?.textContent).toContain('Current connection');
    button('Connection').click(); await settle();
    expect((document.getElementById('ssh-settings-label') as HTMLInputElement).value).toBe('Retained draft');
  });
  it('opens Cloud information without Local access controls or requests', async () => {
    const h = await mount(async () => success);
    button('Settings for cloud-fixture').click(); await settle();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('managed by Redeven Cloud');
    expect(document.getElementById('local-ui-port')).toBeNull();
    expect(h.settings.load).not.toHaveBeenCalled();
    expect(h.settings.save).not.toHaveBeenCalled();
  });

  it('preserves settings content and interaction state through real background health snapshots', async () => {
    const { inputs } = mixedEnvironmentFixture({ linkState: 'unbound' });
    const original = Object.values(inputs.managedRuntimePresenceByTargetID).find(entry => entry.kind === 'ssh_environment')!;
    const presence = { ...original, local_ui_urls: [original.local_ui_url, 'http://127.0.0.1:23999/', 'http://[::1]:23999/',
      ...Array.from({ length: 8 }, (_, index) => `http://192.168.1.${index + 10}:23999/`)] };
    const store = new DesktopWelcomeRuntimeHealthStore(() => undefined);
    const result = { presence, health: desktopWelcomeOnlineRuntimeHealth('ssh_runtime_probe', presence) };
    const target: DesktopWelcomeRuntimeHealthTarget = {
      key: presence.target_id, environment_id: presence.environment_id, slot: 'runtime_target', auto_refresh_enabled: true,
      checking_health: { status: 'offline', checked_at_unix_ms: 0, source: 'ssh_runtime_probe', offline_reason_code: 'unverified' },
      probe: async () => result,
    };
    const entry = buildDesktopWelcomeSnapshot(inputs).environments.find(environment => environment.id === presence.environment_id)!;
    const sessionTarget = buildSSHDesktopTarget(entry.ssh_details!, { environmentID: entry.id, label: entry.label });
    const snapshot = () => buildDesktopWelcomeSnapshot({ ...inputs, ...store.snapshot(), openSessions: [{
      session_key: sessionTarget.session_key, target: sessionTarget, lifecycle: 'open',
      startup: { local_ui_url: presence.local_ui_url, local_ui_urls: [presence.local_ui_url],
        started_at_unix_ms: presence.started_at_unix_ms - 60_000, runtime_service: presence.runtime_service },
    }] });
    await store.refresh([target]);
    const h = await mount(async () => ({ ok: true, snapshot: { ...success.snapshot!, environment_id: presence.environment_id,
      environment_label: presence.label, runtime_connection: { host_access: presence.host_access, placement: presence.placement },
      runtime_started_at_unix_ms: presence.started_at_unix_ms } }), undefined, snapshot());
    const security = vi.fn(async () => ({ https_ready: false, enabled: false, password_configured: false,
      recovery_pending: false, recovery_codes_remaining: 0, revision: 1 }));
    const certificate = vi.fn<NonNullable<DesktopWelcomeRuntime['settings']['certificate']>>(async () => ({
      status: 'failed', code: 'local_ui_device_ca_missing', identity: 'missing', can_manage: true,
    }));
    Object.assign(h.settings, { certificate });
    vi.stubGlobal('redevenDesktopSettings', { ...h.settings, security });
    button(`Settings for ${presence.label}`).click(); await settle();
    input('ssh-settings-label', 'Unsaved connection');
    button('Access & security').click(); await settle();
    const dialog = document.querySelector('[role="dialog"]')!;
    const overview = dialog.querySelector('.environment-access-overview')!;
    const status = overview.querySelector('.environment-access-status')!;
    const statusLabel = status.textContent;
    const statusTone = status.getAttribute('data-status-tone');
    const details = dialog.querySelector<HTMLDetailsElement>('.redeven-endpoint-listener')!;
    details.open = true;
    const filter = dialog.querySelector<HTMLInputElement>('.redeven-address-filter input[type="search"]')!;
    filter.value = '192.168'; filter.dispatchEvent(new Event('input', { bubbles: true }));
    filter.focus(); filter.setSelectionRange(2, 5);
    const rows = [...dialog.querySelectorAll('[data-endpoint-id]')];
    expect(rows.length).toBeGreaterThan(10);
    const securityReads = security.mock.calls.length;
    const certificateReads = certificate.mock.calls.length;
    expect(securityReads).toBe(1);
    expect(certificateReads).toBe(1);
    const assertContinuity = () => {
      expect(document.querySelector('[role="dialog"]')).toBe(dialog);
      expect(dialog.querySelector('.environment-access-overview')).toBe(overview);
      expect(status.textContent).toBe(statusLabel);
      expect(status.getAttribute('data-status-tone')).toBe(statusTone);
      const currentRows = [...dialog.querySelectorAll('[data-endpoint-id]')];
      expect(currentRows).toHaveLength(rows.length);
      currentRows.forEach((row, index) => expect(row).toBe(rows[index]));
      expect(dialog.querySelector('.redeven-endpoint-listener')).toBe(details);
      expect(details.open).toBe(true);
      expect(dialog.querySelector('.redeven-address-filter input[type="search"]')).toBe(filter);
      expect(document.activeElement).toBe(filter);
      expect(filter.value).toBe('192.168');
      expect([filter.selectionStart, filter.selectionEnd]).toEqual([2, 5]);
      expect(h.settings.load).toHaveBeenCalledTimes(1);
      expect(security).toHaveBeenCalledTimes(securityReads);
      expect(certificate).toHaveBeenCalledTimes(certificateReads);
    };
    for (let cycle = 0; cycle < 2; cycle += 1) {
      const probe = deferred<DesktopWelcomeRuntimeHealthProbeResult>();
      const refresh = store.refresh([{ ...target, probe: () => probe.promise }], { force: true });
      h.publish(snapshot()); await settle();
      assertContinuity();
      probe.resolve(result); await refresh;
      h.publish(snapshot()); await settle();
      assertContinuity();
    }
    button('Connection').click(); await settle();
    expect((document.getElementById('ssh-settings-label') as HTMLInputElement).value).toBe('Unsaved connection');
    button('Access & security').click(); await settle();
    input('local-ui-port', '25000');
    const port = document.getElementById('local-ui-port') as HTMLInputElement;
    const probe = deferred<DesktopWelcomeRuntimeHealthProbeResult>();
    const refresh = store.refresh([{ ...target, probe: () => probe.promise }], { force: true });
    h.publish(snapshot()); await settle();
    expect(document.getElementById('local-ui-port')).toBe(port);
    expect(port.value).toBe('25000');
    probe.resolve({ health: { ...target.checking_health, freshness: 'fresh', offline_reason_code: 'not_started' } });
    await refresh; h.publish(snapshot()); await settle();
    expect(port.value).toBe('25000');
    expect(h.settings.load).toHaveBeenCalledTimes(1);
    const restarted = { ...presence, started_at_unix_ms: presence.started_at_unix_ms + 1000 };
    await store.refresh([{ ...target, probe: async () => ({
      presence: restarted, health: desktopWelcomeOnlineRuntimeHealth('ssh_runtime_probe', restarted),
    }) }], { force: true });
    h.publish(snapshot()); await settle();
    expect(document.getElementById('local-ui-port')).toBe(port);
    expect(port.value).toBe('25000');
    expect(security).toHaveBeenCalledTimes(securityReads + 1);
    expect(certificate).toHaveBeenCalledTimes(certificateReads);
    expect(h.settings.load).toHaveBeenCalledTimes(1);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function accessEditor() {
  if (!document.getElementById('local-ui-port')) {
    const label = document.querySelector('.access-flow-review') ? 'Edit changes' : 'Change access';
    button(label).click();
  }
  return document.getElementById('local-ui-port') as HTMLInputElement;
}
async function waitForAccessEditor() {
  await vi.waitFor(() => {
    expect(document.getElementById('local-ui-port') || [...document.querySelectorAll('button')].find(entry => controlText(entry) === 'Change access')).toBeTruthy();
  });
}
function input(id: string, value: string) {
  if (id === 'local-ui-port') accessEditor();
  const field = document.getElementById(id) as HTMLInputElement;
  field.value = value; field.dispatchEvent(new Event('input', { bubbles: true }));
}
async function closeEditor() {
  document.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Close"]')!.click();
  await new Promise(resolve => setTimeout(resolve, 250));
}

type RestartRequest = Extract<DesktopLauncherActionRequest, { kind: 'restart_environment_runtime' }>;
function restartProgress(request: RestartRequest, status: 'running' | 'succeeded' | 'failed' | 'canceled' = 'running'): DesktopLauncherActionProgress {
  const phase = status === 'succeeded' ? 'runtime_ready' : 'stopping_runtime_process';
  return { action: request.kind, environment_id: request.environment_id, environment_label: 'Fixture SSH',
    operation_key: request.operation_key, started_at_unix_ms: request.operation_started_at_unix_ms,
    status, phase, title: 'Restart Runtime', detail: status === 'failed' ? 'Fixture restart failure' : 'Stopping the running Runtime.',
    cancelable: status === 'running', active_progress_surface: 'runtime_lifecycle',
    lifecycle_progress: runtimeLifecycleProgress({ location: 'ssh_host', operation: 'restart', phase,
      targetID: request.environment_id!, targetLabel: 'Fixture SSH' }),
  };
}
async function restartHarness() {
  const h = await mount(async () => success);
  h.publish({ ...h.snapshot, environments: h.snapshot.environments.map(entry => entry.id === id ? {
    ...entry, runtime_operations: { ...entry.runtime_operations, restart: { ...entry.runtime_operations.restart, availability: 'available' } },
  } : entry) });
  const jobs: Array<{ request: RestartRequest; resolve: (result: DesktopLauncherActionResult) => void }> = [];
  h.performAction.mockImplementation(request => {
    if (request.kind !== 'restart_environment_runtime') return Promise.resolve({ ok: true, outcome: 'canceled_launcher_operation' });
    const pending = deferred<DesktopLauncherActionResult>();
    jobs.push({ request, resolve: pending.resolve });
    return pending.promise;
  });
  const publish = (status: 'running' | 'succeeded' | 'failed' | 'canceled' = 'running') => {
    h.publish({ ...h.snapshot, action_progress: [restartProgress(jobs.at(-1)!.request, status)] });
  };
  const open = async () => { button('Settings for Fixture SSH').click(); await settle(); button('Access & security').click(); await waitForAccessEditor(); };
  const submit = async () => { await open(); input('local-ui-port', '25000'); button('Save and restart').click(); await settle(); };
  return { ...h, get snapshot() { return h.snapshot; }, open, submit, jobs, progress: publish };
}
const finishMotion = () => new Promise(resolve => setTimeout(resolve, 220));
const progressPanel = () => document.querySelector('.redeven-environment-progress');

describe('settings restart handoff', () => {
  it('hands a saved draft to the card progress before restart completes', async () => {
    const restart = deferred<DesktopLauncherActionResult>();
    const h = await mount(async () => success);
    h.publish({ ...h.snapshot, environments: h.snapshot.environments.map(entry => entry.id === id ? {
      ...entry, runtime_operations: { ...entry.runtime_operations, restart: { ...entry.runtime_operations.restart, availability: 'available' } },
    } : entry) });
    h.performAction.mockImplementation(request => {
      if (request.kind !== 'restart_environment_runtime') throw new Error('Unexpected action');
      h.publish({ ...h.snapshot, action_progress: [{
        action: request.kind, environment_id: id, environment_label: 'Fixture SSH',
        operation_key: request.operation_key, started_at_unix_ms: request.operation_started_at_unix_ms,
        status: 'running', phase: 'stopping_runtime_process', title: 'Restart Runtime', detail: 'Stopping the running Runtime.',
        active_progress_surface: 'runtime_lifecycle',
        lifecycle_progress: runtimeLifecycleProgress({ location: 'ssh_host', operation: 'restart', phase: 'stopping_runtime_process',
          targetID: id, targetLabel: 'Fixture SSH' }),
      }] });
      return restart.promise;
    });
    button('Settings for Fixture SSH').click(); await settle(); button('Access & security').click(); await waitForAccessEditor();
    input('local-ui-port', '25000'); button('Save and restart').click();
    await vi.waitFor(() => expect(document.querySelector('.redeven-unified-settings-dialog')).toBeNull());
    expect(document.querySelector('.redeven-environment-progress')?.textContent).toContain('Fixture SSH');
    expect(document.querySelector('.redeven-environment-progress')?.textContent).toContain('Stopping');
    expect(h.settings.save).toHaveBeenCalledTimes(1);
    expect(h.performAction).toHaveBeenCalledTimes(1);
    restart.resolve({ ok: true, outcome: 'restarted_environment_runtime' }); await settle();
  });
  it('shows only the selected save action as pending and retains a rejected draft', async () => {
    const h = await restartHarness(), saved = deferred<DesktopSettingsResult>();
    vi.mocked(h.settings.save).mockReturnValue(saved.promise);
    await h.submit();
    expect(button('Saving…').getAttribute('disabled')).not.toBeNull();
    expect((button('Save for next restart') as HTMLButtonElement).disabled).toBe(true);
    (button('Saving…') as HTMLButtonElement).click();
    expect(h.settings.save).toHaveBeenCalledTimes(1);
    expect(h.jobs).toHaveLength(0);
    saved.resolve({ ok: false, error: 'Fixture save denied' }); await settle();
    expect(document.querySelector('.redeven-unified-settings-dialog')?.textContent).toContain('Fixture save denied');
    expect(accessEditor().value).toBe('25000');
    expect(h.jobs).toHaveLength(0);
  });
  it('shows admission honestly, ignores old progress, and never reopens after Escape', async () => {
    const h = await restartHarness();
    await h.submit(); await finishMotion();
    expect(progressPanel()?.textContent).toContain('Submitting restart request');
    expect(progressPanel()?.querySelector('.redeven-environment-progress__meter')).toBeNull();
    h.publish({ ...h.snapshot, action_progress: [{ ...restartProgress(h.jobs[0].request, 'failed'), operation_key: 'old', started_at_unix_ms: 1 }] });
    await settle(); expect(progressPanel()?.textContent).not.toContain('Fixture restart failure');
    h.progress(); await settle();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.waitFor(() => expect(progressPanel()).toBeNull());
    h.progress('succeeded'); h.jobs[0].resolve({ ok: true, outcome: 'restarted_environment_runtime' }); await settle();
    expect(progressPanel()).toBeNull();
    expect(h.performAction.mock.calls.some(([request]) => request.kind === 'cancel_launcher_operation')).toBe(false);
  });
  it('retains an instant result after snapshots retire it and returns to freshly loaded access settings', async () => {
    const h = await restartHarness(); await h.submit();
    h.progress('succeeded'); h.jobs[0].resolve({ ok: true, outcome: 'restarted_environment_runtime' });
    await finishMotion();
    expect(progressPanel()?.textContent).toContain('Settings applied. The environment is ready.');
    h.publish({ ...h.snapshot, action_progress: [] }); await settle();
    expect(progressPanel()?.textContent).toContain('Settings applied. The environment is ready.');
    expect((document.querySelector('.redeven-desktop-toast-viewport')?.textContent ?? '')).not.toContain('Runtime restarted');
    button('Return to settings').click(); await finishMotion();
    expect(document.querySelector('.redeven-unified-settings-dialog')).not.toBeNull();
    expect(h.settings.load).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('Access & security');
  });
  it.each(['failed', 'canceled'] as const)('keeps saved settings distinct from a %s restart and retries only restart', async status => {
    const h = await restartHarness(); await h.submit(); h.progress(status);
    h.jobs[0].resolve({ ok: false, code: 'action_invalid', scope: 'environment', message: 'Fixture restart failure' });
    await finishMotion();
    expect(progressPanel()?.textContent).toContain('Settings are saved, but the restart did not complete.');
    button('Retry restart').click(); await settle();
    expect(h.jobs).toHaveLength(2);
    expect(h.jobs[1].request.operation_key).not.toBe(h.jobs[0].request.operation_key);
    expect(h.settings.save).toHaveBeenCalledTimes(1);
    expect(progressPanel()?.textContent).toContain('Submitting restart request');
    h.progress('succeeded'); h.jobs[1].resolve({ ok: true, outcome: 'restarted_environment_runtime' }); await settle();
  });
  it('keeps an admission error in the same card without inventing lifecycle progress', async () => {
    const h = await restartHarness(); await h.submit();
    h.jobs[0].resolve({ ok: false, code: 'action_invalid', scope: 'environment', message: 'Restart admission refused' }); await finishMotion();
    expect(progressPanel()?.textContent).toContain('Restart admission refused');
    expect(progressPanel()?.textContent).toContain('Settings are saved');
    expect(progressPanel()?.querySelector('.redeven-environment-progress__meter')).toBeNull();
    button('Retry restart').click(); await settle(); expect(h.settings.save).toHaveBeenCalledTimes(1);
    h.progress('succeeded'); h.jobs[1].resolve({ ok: true, outcome: 'restarted_environment_runtime' }); await settle();
  });
  it.each([false, true])('focuses the conflicting owner without claiming settings applied, delayed progress=%s', async delayed => {
    const h = await restartHarness(); await h.submit();
    const owner = { ...restartProgress(h.jobs[0].request), operation_key: 'another-operation', started_at_unix_ms: 42 };
    if (!delayed) h.publish({ ...h.snapshot, action_progress: [owner] });
    h.jobs[0].resolve({ ok: false, code: 'runtime_lifecycle_in_progress', scope: 'environment',
      message: 'Another operation is running', operation_key: owner.operation_key, environment_id: id });
    await finishMotion();
    if (delayed) { h.publish({ ...h.snapshot, action_progress: [owner] }); await settle(); }
    expect(progressPanel()).not.toBeNull();
    expect(progressPanel()?.textContent).toContain('Stopping');
    h.publish({ ...h.snapshot, action_progress: [{ ...owner, status: 'succeeded' }] }); await settle();
    expect(progressPanel()?.textContent).not.toContain('Settings applied.');
    expect(h.jobs).toHaveLength(1); expect(h.settings.save).toHaveBeenCalledTimes(1);
  });
  it('does not reveal delayed conflicting progress after its panel is dismissed', async () => {
    const h = await restartHarness(); await h.submit(); await finishMotion();
    h.jobs[0].resolve({ ok: false, code: 'runtime_lifecycle_in_progress', scope: 'environment',
      message: 'Another operation is running', operation_key: 'another-operation', environment_id: id });
    await settle();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await finishMotion();
    h.publish({ ...h.snapshot, action_progress: [{ ...restartProgress(h.jobs[0].request), operation_key: 'another-operation', started_at_unix_ms: 42 }] });
    await settle(); expect(progressPanel()).toBeNull();
  });
  it('shows an existing Open operation when it rejects the settings restart', async () => {
    const h = await restartHarness(); await h.submit();
    const owner: DesktopLauncherActionProgress = {
      action: 'open_ssh_environment', environment_id: id, environment_label: 'Fixture SSH',
      operation_key: 'existing-open', started_at_unix_ms: 42, status: 'running', phase: 'opening_window',
      title: 'Opening environment', detail: 'Opening the existing session',
      active_progress_surface: 'open',
      open_progress: openConnectionProgress({ location: 'ssh_host', phase: 'opening_window', environmentID: id, environmentLabel: 'Fixture SSH', targetID: id, targetLabel: 'Fixture SSH' }),
    };
    h.publish({ ...h.snapshot, action_progress: [owner] });
    h.jobs[0].resolve({ ok: false, code: 'runtime_lifecycle_in_progress', scope: 'environment',
      message: 'Another operation is running', operation_key: owner.operation_key, environment_id: id });
    await finishMotion();
    expect(progressPanel()?.textContent).toContain('Opening');
    expect(progressPanel()?.textContent).not.toContain('Settings applied.');
  });
  it('can reopen the saved restart result and its recovery navigation after dismissal', async () => {
    const h = await restartHarness(); await h.submit();
    h.progress('succeeded'); h.jobs[0].resolve({ ok: true, outcome: 'restarted_environment_runtime' }); await finishMotion();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.waitFor(() => expect(progressPanel()).toBeNull());
    const trigger = document.querySelector<HTMLButtonElement>(`[data-owner-id="${id}"] .redeven-split-action-primary button`)!;
    trigger.click(); await settle();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(progressPanel()?.closest('.redeven-popover-panel-collapse--open')).not.toBeNull();
    expect(progressPanel()?.textContent).toContain('Return to settings');
  });
  it('releases the saved restart result when a newer owner operation arrives', async () => {
    const h = await restartHarness(); await h.submit();
    h.progress('succeeded'); h.jobs[0].resolve({ ok: true, outcome: 'restarted_environment_runtime' }); await finishMotion();
    h.publish({ ...h.snapshot, action_progress: [{
      action: 'open_ssh_environment', environment_id: id, status: 'running', phase: 'opening_window',
      operation_key: 'subsequent-open', started_at_unix_ms: Date.now(), title: 'Opening environment', detail: '',
      active_progress_surface: 'open',
      open_progress: openConnectionProgress({ location: 'ssh_host', phase: 'opening_window', environmentID: id, environmentLabel: 'Fixture SSH', targetID: id, targetLabel: 'Fixture SSH' }),
    }] }); await settle();
    expect(progressPanel()?.textContent).toContain('Opening');
    expect(progressPanel()?.textContent).not.toContain('Settings applied.');
    expect(progressPanel()?.textContent).not.toContain('Return to settings');
  });
  it('protects the connection draft and can discard only that draft without losing access edits', async () => {
    const h = await restartHarness(); await h.open(); input('local-ui-port', '25000');
    button('Connection').click(); await settle(); input('ssh-settings-label', 'Unsaved name');
    button('Access & security').click(); await settle();
    expect((button('Save and restart') as HTMLButtonElement).disabled).toBe(true);
    expect((button('Save for next restart') as HTMLButtonElement).disabled).toBe(false);
    button('Go to connection settings').click(); await settle();
    button('Discard connection changes').click(); await settle();
    expect((document.getElementById('ssh-settings-label') as HTMLInputElement).value).toBe('Fixture SSH');
    button('Access & security').click(); await settle();
    expect(accessEditor().value).toBe('25000');
    expect((button('Save and restart') as HTMLButtonElement).disabled).toBe(false);
    button('Save for next restart').click(); await settle();
    expect(h.jobs).toHaveLength(0);
    expect(document.querySelector('.redeven-unified-settings-dialog')).not.toBeNull();
  });
  it.each([true, false])('continues two-factor setup only on explicit return and owner HTTPS readiness=%s', async ready => {
    const h = await restartHarness();
    let httpsReady = false;
    const security = vi.fn(async () => ({ https_ready: httpsReady, enabled: false, password_configured: false,
      recovery_pending: false, recovery_codes_remaining: 0, revision: 1 }));
    vi.stubGlobal('redevenDesktopSettings', { ...h.settings, security });
    Object.assign(h.settings, { certificate: vi.fn(async () => ({ status: 'ready', code: '', identity: 'ready', can_manage: true, certificate_kind: 'server' })) });
    await h.open(); button('Configure HTTPS').click(); await settle();
    button('Save and restart').click(); await settle();
    h.progress('succeeded'); h.jobs[0].resolve({ ok: true, outcome: 'restarted_environment_runtime' }); await finishMotion();
    expect(document.querySelector('.redeven-unified-settings-dialog')).toBeNull();
    expect(progressPanel()?.textContent).toContain('Continue two-factor setup');
    expect(security).toHaveBeenCalledTimes(1);
    httpsReady = ready;
    button('Continue two-factor setup').click(); await finishMotion();
    expect(security).toHaveBeenCalledTimes(2);
    if (ready) expect(controlText(document.activeElement)).toBe('Set up');
    else expect(document.querySelector('.two-factor-setting')?.textContent).toContain('Set up HTTPS first');
  });
  it('does not restart a registration removed while saving', async () => {
    const h = await restartHarness(), saved = deferred<DesktopSettingsResult>();
    vi.mocked(h.settings.save).mockReturnValue(saved.promise); await h.submit();
    h.publish({ ...h.snapshot, environments: h.snapshot.environments.filter(entry => entry.id !== id) });
    saved.resolve(success); await finishMotion();
    expect(h.jobs).toHaveLength(0); expect(progressPanel()).toBeNull();
  });
});

describe('settings entry asynchronous isolation', () => {
  it.each(['Fixture SSH', 'Other SSH'])('ignores a delayed response after reopening %s from its card', async label => {
    const old = deferred<DesktopSettingsResult>();
    const load = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue({ ok: false, error: 'Current target diagnostic' });
    await mount(load);
    button('Settings for Fixture SSH').click(); await settle();
    button('Access & security').click();
    await vi.waitFor(() => {
      expect(load).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Loading access settings');
    });
    await closeEditor();
    button(`Settings for ${label}`).click(); await settle();
    const dialog = document.querySelector('[role="dialog"]');
    button('Access & security').click(); await settle();
    old.resolve(success); await settle();
    expect(document.querySelector('[role="dialog"]')).toBe(dialog);
    expect(dialog?.textContent).toContain('Current target diagnostic');
    expect(dialog?.textContent).not.toContain('Current connection');
    button('Connection').click(); await settle();
    expect((document.getElementById('ssh-settings-label') as HTMLInputElement).value).toBe(label);
  });
  it('does not deliver a closed connection save failure into the next editor', async () => {
    const old = deferred<DesktopLauncherActionResult>();
    await mount(async () => success, () => old.promise);
    button('Settings for Fixture SSH').click(); await settle();
    input('ssh-settings-label', 'Renamed'); button('Save changes').click(); await settle();
    await closeEditor(); button('Settings for Other SSH').click(); await settle();
    old.resolve({ ok: false, code: 'action_invalid', scope: 'dialog', message: 'Old save rejected' } as DesktopLauncherActionResult);
    await settle();
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('Old save rejected');
    expect((document.getElementById('ssh-settings-label') as HTMLInputElement).value).toBe('Other SSH');
  });
  it('retains a deleted target draft while rejecting its pending access response', async () => {
    const old = deferred<DesktopSettingsResult>();
    const h = await mount(() => old.promise);
    button('Settings for Fixture SSH').click(); await settle();
    input('ssh-settings-label', 'Retained deleted connection');
    const dialog = document.querySelector('[role=dialog]')!;
    button('Access & security').click();
    h.publish({ ...h.snapshot, environments: h.snapshot.environments.filter(entry => entry.id !== id) });
    await new Promise(resolve => setTimeout(resolve, 250));
    old.resolve(success); await settle();
    expect(document.querySelector('[role=dialog]')).toBe(dialog);
    expect(openTargetFeedback(dialog).textContent).toContain('Verify current target');
    button('Connection').click(); await settle();
    expect((document.getElementById('ssh-settings-label') as HTMLInputElement).value).toBe('Retained deleted connection');
    expect((button('Save changes') as HTMLButtonElement).disabled).toBe(true);
    button('Cancel').click(); await new Promise(resolve => setTimeout(resolve, 250));
    expect(document.querySelector('[role=dialog]')).toBeNull();
  });
  it('blocks a connection identity edit only while access changes remain, then rebinds the committed ID', async () => {
    const h = await mount(async request => success.ok ? { ...success, snapshot: { ...success.snapshot, environment_id: request.environment_id } } : success);
    button('Settings for Fixture SSH').click(); await settle();
    button('Access & security').click(); await waitForAccessEditor(); input('local-ui-port', '25000');
    button('Connection').click(); await settle(); input('ssh-settings-ssh_destination', 'new-host');
    expect((button('Save changes') as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Save or discard');
    button('Access & security').click(); await waitForAccessEditor(); input('local-ui-port', '23998');
    button('Connection').click(); await settle();
    expect((button('Save changes') as HTMLButtonElement).disabled).toBe(false);
    const target = h.snapshot.environments.find(entry => entry.id === id)!;
    const committedID = 'runtime:committed';
    h.performAction.mockImplementation(async () => {
      h.publish({ ...h.snapshot, environments: h.snapshot.environments.map(entry => entry.id === id ? {
        ...target, id: committedID, registration_ref: { kind: 'runtime_target', id: committedID as never },
        ssh_details: { ...target.ssh_details!, ssh_destination: 'new-host' },
      } : entry) });
      return { ok: true, outcome: 'saved_environment', environment_id: committedID };
    });
    button('Save changes').click(); await settle();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect((document.getElementById('ssh-settings-ssh_destination') as HTMLInputElement).value).toBe('new-host');
    button('Access & security').click(); await settle();
    expect(h.settings.load).toHaveBeenLastCalledWith({ environment_id: committedID, dialog_token: expect.any(Number) });
  });
  it('preserves an access draft while saving only a connection name', async () => {
    const h = await mount(async () => success);
    button('Settings for Fixture SSH').click(); await settle(); button('Access & security').click(); await waitForAccessEditor();
    input('local-ui-port', '25000'); button('Connection').click(); await settle(); input('ssh-settings-label', 'Renamed');
    h.performAction.mockImplementation(async () => {
      h.publish({ ...h.snapshot, environments: h.snapshot.environments.map(entry => entry.id === id ? { ...entry, label: 'Renamed' } : entry) });
      return { ok: true, outcome: 'saved_environment', environment_id: id };
    });
    await vi.waitFor(() => expect((button('Save changes') as HTMLButtonElement).disabled).toBe(false));
    button('Save changes').click(); await settle(); button('Access & security').click(); await settle();
    expect(accessEditor().value).toBe('25000');
    expect(h.settings.save).not.toHaveBeenCalled(); expect(h.settings.load).toHaveBeenCalledTimes(1);
  });
  it('keeps the type picker stable and restores each creation draft without carrying a Gateway choice to another target', async () => {
    const h = await mount(async () => success);
    button('SSH').click(); await settle();
    const dialog = document.querySelector('[role=dialog]')!;
    const type = (label: string) => [...dialog.querySelectorAll<HTMLButtonElement>('[role=radio]')].find(node => node.ariaLabel === label)!;
    const ssh = type('SSH Host');
    expect(dialog.textContent).not.toContain('Gateway');
    expect(dialog.querySelector('[role=switch]')).toBeNull();
    input('ssh-settings-ssh_destination', 'staging');
    input('ssh-settings-ssh_port', '2222');
    button('Advanced settings').click(); await settle();
    const gateway = () => dialog.querySelector<HTMLInputElement>('#new-environment-gateway');
    gateway()!.click();
    input('ssh-settings-connect_timeout_seconds', '0');
    type('Redeven URL').click(); await settle();
    expect(ssh.isConnected).toBe(true);
    button('Advanced settings').click(); await settle();
    expect(gateway()).toBeNull();
    input('environment-url', 'http://127.0.0.1:24000/');
    ssh.click(); await settle();
    expect(document.querySelector<HTMLInputElement>('#ssh-settings-ssh_port')!.value).toBe('2222');
    button('Add environment').click(); await settle();
    expect(document.activeElement?.id).toBe('ssh-settings-connect_timeout_seconds');
    expect(gateway()!.checked).toBe(true);
    expect(h.performAction).not.toHaveBeenCalled();
    type('Redeven URL').click(); await settle();
    button('Add environment').click(); await settle();
    expect(h.performAction).toHaveBeenCalledWith(expect.objectContaining({ kind: 'upsert_environment_registration',
      registration: expect.objectContaining({ label: '127.0.0.1:24000', auto_runtime_probe_enabled: false }) }));
    await vi.waitFor(() => expect(document.querySelector('#environment-url')).toBeNull());
  });
  it('saves a single destination with defaults and starts Gateway setup only on explicit opt-in', async () => {
    const h = await mount(async () => success);
    button('SSH').click(); await settle();
    input('ssh-settings-ssh_destination', 'fixture-host');
    button('Advanced settings').click(); await settle();
    document.querySelector<HTMLInputElement>('#new-environment-gateway')!.click();
    button('Add environment').click();
    await vi.waitFor(() => expect(document.querySelector('[role=dialog]')?.textContent).toContain('Add Gateway access'));
    expect(h.performAction).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'upsert_environment_registration', registration: expect.objectContaining({
        label: 'fixture-host', auto_runtime_probe_enabled: false,
        host_access: expect.objectContaining({ ssh: expect.objectContaining({ auth_mode: 'key_agent', ssh_port: null }) }),
      }),
    }));
    expect(h.performAction.mock.calls.some(([request]) => request.kind === 'manage_runtime_gateway')).toBe(false);
  });
  it('uses the shared SSH form and validation for creation', async () => {
    const h = await mount(async () => success);
    button('SSH').click(); await settle();
    input('ssh-settings-ssh_destination', 'new-host'); input('ssh-settings-label', 'Created');
    button('Add environment').click(); await settle();
    expect(h.performAction).toHaveBeenCalledWith(expect.objectContaining({ kind: 'upsert_environment_registration', registration: expect.objectContaining({ label: 'Created' }) }));
  });

  it('opens Local directly in access settings without a connection tab', async () => {
    const h = await mount(async request => success.ok ? { ...success, snapshot: { ...success.snapshot, environment_id: request.environment_id, environment_kind: 'local' } } : success);
    const local = h.snapshot.environments.find(entry => entry.registration_ref?.kind === 'local_environment')!;
    button(`Settings for ${local.label}`).click(); await settle();
    expect(h.settings.load).toHaveBeenCalledWith({ environment_id: local.id, dialog_token: expect.any(Number) });
    expect(document.querySelector('[role="dialog"] [role="tablist"]')).toBeNull();
    expect(button('Change access')).not.toBeNull();
  });
  it.each(['wsl', 'container', 'url'] as const)('opens the %s connection section without access I/O', async kind => {
    const h = await mount(async () => ({ ok: false, code: 'SETTINGS_WSL_STOPPED', error: 'WSL stopped' }));
    const original = h.snapshot.environments.find(entry => entry.id === id)!;
    const entry: DesktopEnvironmentEntry = { ...original, id: `fixture-${kind}`, label: `Fixture ${kind}`,
      ...(kind === 'wsl' ? { kind: 'wsl_environment', managed_runtime_host_access: { kind: 'wsl_host', distribution_name: 'Ubuntu', linux_user: 'dev' } } : {}),
      ...(kind === 'container' ? { managed_runtime_host_access: { kind: 'local_host' }, managed_runtime_placement: {
        kind: 'container_process', container_engine: 'docker', container_id: 'fixture-container', container_ref: 'fixture-container', container_label: 'Container', runtime_root: '/root/.redeven', bridge_strategy: 'exec_stream',
      } } : {}),
      ...(kind === 'url' ? { kind: 'external_local_ui', registration_ref: { kind: 'saved_environment', id: 'fixture-url' }, local_ui_url: 'https://example.invalid/' } : {}),
    };
    h.publish({ ...h.snapshot, environments: [...h.snapshot.environments, entry] }); await settle();
    button(`Settings for Fixture ${kind}`).click(); await settle();
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(h.settings.load).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"] [role="tablist"]') !== null).toBe(kind === 'wsl' || kind === 'container');
    if (kind === 'wsl') {
      expect(document.getElementById('wsl-settings-name')).not.toBeNull();
      button('Access & security').click(); await settle();
      await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Start this WSL'));
      expect(h.performAction).not.toHaveBeenCalled();
      button('Connection').click(); await settle(); input('wsl-settings-name', 'Renamed WSL');
      h.performAction.mockResolvedValue({ ok: false, code: 'action_invalid', scope: 'dialog', message: 'WSL name save failed' } as DesktopLauncherActionResult);
      button('Save changes').click(); await settle();
      expect([...document.querySelectorAll('[role="dialog"] [role="alert"]')].map(el => el.textContent)).toContain('WSL name save failed');
      expect((document.getElementById('wsl-settings-name') as HTMLInputElement).value).toBe('Renamed WSL');
    }

  });

  it('finishes a submitted save-and-restart for its original target after the window closes', async () => {
    const h = await mount(async () => success);
    const saved = deferred<DesktopSettingsResult>();
    vi.mocked(h.settings.save).mockReturnValue(saved.promise);
    h.publish({ ...h.snapshot, environments: h.snapshot.environments.map(entry => entry.id === id ? {
      ...entry, runtime_operations: { ...entry.runtime_operations, restart: { ...entry.runtime_operations.restart, availability: 'available' } },
    } : entry) });
    button('Settings for Fixture SSH').click(); await settle(); button('Access & security').click(); await waitForAccessEditor();
    input('local-ui-port', '25000'); button('Save and restart').click(); await settle();
    await closeEditor(); button('Settings for Other SSH').click(); await settle();
    saved.resolve(success); await settle();
    expect(h.performAction).toHaveBeenCalledWith(expect.objectContaining({ kind: 'restart_environment_runtime', environment_id: id }));
    expect((document.getElementById('ssh-settings-label') as HTMLInputElement).value).toBe('Other SSH');
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('could not restart');
  });

});


describe('environment card refresh continuity', () => {
  it('updates copy availability and values in retained fact rows', async () => {
    const h = await mount(async () => success);
    const copy = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText: copy } });
    const refresh = (env_public_id: string) => h.publish({ ...structuredClone(h.snapshot),
      environments: h.snapshot.environments.map(entry => entry.kind === 'provider_environment'
        ? { ...entry, env_public_id } : { ...entry }),
    });
    refresh(''); await settle();
    const card = button('Settings for cloud-fixture').closest('.redeven-environment-card')!;
    const fact = [...card.querySelectorAll('.redeven-card-fact-row')].find(row => row.querySelector('.redeven-card-fact-label')?.textContent === 'ENV ID')!;
    const value = fact.querySelector<HTMLElement>('.redeven-card-fact-value')!;
    value.click(); expect(copy).not.toHaveBeenCalled();
    refresh('current-environment-id'); await settle();
    expect(fact.querySelector('.redeven-card-fact-value')).toBe(value);
    value.click(); await settle();
    expect(copy).toHaveBeenLastCalledWith('current-environment-id');
    refresh('next-environment-id'); await settle();
    expect(value.querySelector('.redeven-card-fact-copy-icon--active')).toBeNull();
    value.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle();
    expect(copy).toHaveBeenLastCalledWith('next-environment-id');
    refresh(''); await settle(); copy.mockClear();
    value.click(); value.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(copy).not.toHaveBeenCalled();
  });

  it('preserves the open endpoint surface, focus, selection and QR through fresh snapshots', async () => {
    const h = await mount(async () => success);
    const urls = ['https://192.0.2.20:23998/', 'http://localhost:23998/'];
    const refreshed = (addresses = urls) => ({ ...structuredClone(h.snapshot), environments: h.snapshot.environments.map(entry => ({
      ...structuredClone(entry), ...(entry.id === id ? { local_ui_url: addresses[0] ?? '', local_ui_urls: addresses,
        runtime_health: { ...entry.runtime_health, status: 'online' as const, freshness: 'fresh' as const },
      } : {}),
    })) });
    h.publish(refreshed()); await settle();
    const card = button('Settings for Fixture SSH').closest('.redeven-environment-card')!;
    const factBlock = card.querySelector('.redeven-card-facts-block');
    const factRow = factBlock!.firstElementChild;
    const trigger = factBlock!.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!;
    trigger.click(); await settle();
    button('Share connection').click(); await settle();
    const panel = document.querySelector('.redeven-endpoints-popover');
    const host = panel!.querySelector('[data-endpoint-id="host"]')!;
    const value = host.querySelector('.redeven-card-endpoint-value')!;
    const copy = button('Copy SSH host');
    const qr = panel!.querySelector('img');
    copy.focus();
    const range = document.createRange(); range.selectNodeContents(value);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    for (let tick = 0; tick < 4; tick++) {
      const next = refreshed(tick % 2 ? [...urls].reverse() : urls);
      h.publish({ ...next, environments: next.environments.map(entry => entry.id === id
        ? { ...entry, label: `Fixture SSH ${tick}` } : entry) });
      await settle();
      expect(button(`Settings for Fixture SSH ${tick}`).closest('.redeven-environment-card')).toBe(card);
      expect(card.querySelector('.redeven-card-facts-block')).toBe(factBlock);
      expect(factBlock!.firstElementChild).toBe(factRow);
      expect(document.querySelector('.redeven-endpoints-popover')).toBe(panel);
      expect(factBlock!.querySelector('[aria-haspopup="dialog"]')).toBe(trigger);
      expect(panel!.querySelector('[data-endpoint-id="host"]')).toBe(host);
      expect(document.activeElement).toBe(copy);
      expect(selection.toString()).toBe('fixture-host:22');
      expect(panel!.querySelector('img')).toBe(qr);
      expect(panel!.textContent).toContain(`Fixture SSH ${tick}`);
    }
    h.publish(refreshed(['http://localhost:23998/'])); await settle();
    expect(document.querySelector('.redeven-endpoints-popover')).toBe(panel);
    expect(panel!.querySelector('img')).toBeNull();
    expect(panel!.textContent).not.toContain('192.0.2.20');
    h.publish({ ...h.snapshot, environments: h.snapshot.environments.filter(entry => entry.id !== id) });
    await settle();
    expect(document.querySelector('.redeven-endpoints-popover')).not.toBeNull();
    button('Close connection details').click(); await finishMotion();
    expect(document.querySelector('.redeven-endpoints-popover')).toBeNull();
  });
});

it('continues a protected access task after the committed security refresh without remounting the editor', async () => {
  if (!success.ok) throw new Error('Fixture requires an access snapshot');
  const secure = { ...success, snapshot: { ...success.snapshot, local_ui_password_configured: true,
    draft: { ...success.snapshot.draft, local_ui_protocol: 'https' as const } } };
  const refreshed = deferred<DesktopSettingsResult>();
  const load = vi.fn().mockResolvedValueOnce(secure).mockReturnValueOnce(refreshed.promise);
  const h = await mount(load);
  let enabled = true;
  const security = vi.fn(async (request: { action: string }) => {
    if (request.action === 'commit') enabled = false;
    return { https_ready: true, enabled, password_configured: true, recovery_pending: false, recovery_codes_remaining: 8, revision: enabled ? 1 : 2,
      ...(request.action === 'disable' ? { operation_id: 'disable-operation' } : {}) };
  });
  vi.stubGlobal('redevenDesktopSettings', { ...h.settings, security });
  button('Settings for Fixture SSH').click(); await settle(); button('Access & security').click(); await settle();
  button('Change access').click(); button('HTTP').click(); button('Verify and continue').click(); button('Verify and continue').click(); await settle();
  const fields = [...document.querySelectorAll<HTMLInputElement>('#two-factor-owner input')];
  fields.forEach((field, index) => { field.value = index ? '123456' : 'test-only-owner'; field.dispatchEvent(new Event('input', { bubbles: true })); });
  button('Continue').click(); await settle();
  const workflow = document.querySelector('.access-workflow');
  button('Turn off two-factor').click(); await settle();
  expect(document.querySelector('.access-workflow')).toBe(workflow);
  refreshed.resolve(secure); await settle();
  expect(document.querySelector('.access-flow-review')?.textContent).toContain('HTTP');
  expect(document.querySelector('.access-flow-review')?.textContent).not.toContain('HTTPS');
  expect(document.body.textContent).toContain('Two-factor is now off');
});
