import { controlText } from '../../testSupport/controlText';
// @vitest-environment jsdom

import { render } from 'solid-js/web';
import type { JSX } from 'solid-js';
import { PluginPlatformRequestError, PluginTransportError } from '@floegence/redevplugin-ui';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

import { ExternalPluginInstallDialog } from './ExternalPluginInstallDialog';
import { OFFICIAL_PLUGIN_CATALOG_SEED } from './officialPluginCatalog.test-fixture';
import { exampleInspection } from './examplePluginPackage.test-fixture';
import { ExternalPackageInspectionTerminalError } from './pluginApi';
import type {
  ExternalPluginCommitResult,
  ExternalPluginInspection,
  PluginExternalPackageSecuritySummary,
  PluginInventoryItem,
} from './pluginTypes';

vi.mock('@floegence/floe-webapp-core/ui', async importOriginal => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core/ui')>(),
  Dialog: (props: {
    open: boolean;
    title: string;
    description?: string;
    children: JSX.Element;
    footer?: JSX.Element;
    class?: string;
    onOpenChange: (open: boolean) => void;
  }) => props.open ? (
    <section role="dialog" aria-label={props.title} class={props.class}>
      <button data-dialog-dismiss type="button" onClick={() => props.onOpenChange(false)}>Dismiss</button>
      <div>{props.description}</div>
      {props.children}
      <footer>{props.footer}</footer>
    </section>
  ) : null,
}));

const packageHash = 'sha256:8ecf6c0d206ee557c5528e2192b2594b5d097912b83028d43ff1336532b06d13';
const manifestHash = 'sha256:f96534ca709165d0e30f6e7713a57ec0754f84f84ccadc2edc000f19dde7cc3d';
const entriesHash = 'sha256:8a0048517719d934e52406dc6e9964d9ca165728d3e530d2c4df16f619bf17fa';
const confirmationDigest = packageHash;

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
});

function inspection(
  mode: 'manual' | 'automatic' = 'manual',
  approvalState: ExternalPluginInspection['execution_approval']['state'] = 'pending',
): ExternalPluginInspection {
  return {
    inspection_id: 'inspection_external_12345678',
    expires_at: '2026-07-24T12:00:00Z',
    intent: { action: 'install', plugin_instance_id: 'plugini_external_12345678' },
    publisher_id: 'com.example.publisher',
    plugin_id: 'com.example.toolbox',
    version: '1.2.3',
    inspected_hashes: {
      package_sha256: packageHash,
      manifest_sha256: manifestHash,
      entries_sha256: entriesHash,
    },
    source_provenance: {
      kind: 'package_url',
      source_origin: 'https://plugins.example.com',
      source_path: '/toolbox.redevplugin',
      redirect_chain: [],
      package_sha256: packageHash,
      resolved_at: '2026-07-24T10:00:00Z',
    },
    execution_approval: {
      state: approvalState,
      reason_codes: [],
      assessed_at: '2026-07-24T10:00:00Z',
    },
    update_eligibility: {
      state: mode === 'automatic' ? 'automatic_eligible' : 'manual_only',
      reason_codes: [],
      assessed_at: '2026-07-24T10:00:00Z',
    },
    security_summary: {
      summary_sha256: 'sha256:9b30eca232030072294fcabdc98df492609672c92d2d04a545d5790119d1822b',
      permissions: [],
      methods: [],
      capability_contracts: [],
      workers: [],
      network: [],
      storage: [],
      secret_refs: [],
      core_actions: [],
      intents: [],
      surfaces: [],
    },
  };
}

function committedResult(source: ExternalPluginInspection): ExternalPluginCommitResult {
  return {
    plugin: {
      plugin_instance_id: source.intent.plugin_instance_id,
      publisher_id: source.publisher_id,
      plugin_id: source.plugin_id,
      version: source.version,
      active_fingerprint: packageHash,
      package_hash: packageHash,
      manifest_hash: manifestHash,
      entries_hash: entriesHash,
      source_provenance: source.source_provenance,
      execution_approval: { ...source.execution_approval, state: 'user_approved' },
      update_eligibility: source.update_eligibility,
      security_summary: source.security_summary,
      automatic_updates: false,
      enable_state: 'enabled',
      policy_revision: 1,
      management_revision: 1,
      revoke_epoch: 0,
      manifest: {
        schema_version: 'redevplugin.manifest.v9',
        publisher: { publisher_id: source.publisher_id, display_name: 'Example Publisher' },
        plugin: {
          plugin_id: source.plugin_id,
          display_name: 'Example Toolbox',
          version: source.version,
        },
        api: { major: 1 },
        permissions: [],
        presentation: { locales: { default: 'en-US' } },
        surfaces: [],
        workers: [],
        methods: [],
      },
      package_entries: [],
      installed_at: '2026-07-24T10:01:00Z',
      updated_at: '2026-07-24T10:01:00Z',
    },
    operation: { request_id: 'request-1', inspection_id: source.inspection_id, package_sha256: packageHash, plugin_id: source.plugin_id, version: source.version, mutation_outcome: 'committed', execution: { execution_id: 'execution-1', plugin_instance_id: source.intent.plugin_instance_id, kind: 'operation', status: 'completed', cancelable: false, cursor: 0, created_at: '2026-11-05T00:00:00Z', updated_at: '2026-11-05T00:00:00Z' } },
  };
}

function externalUpdateItem(
  source: ExternalPluginInspection = inspection(),
): PluginInventoryItem & { pluginInstanceID: string; managementRevision: number } {
  return {
    inventoryKey: 'instance:plugini_external_12345678',
    pluginID: source.plugin_id,
    pluginInstanceID: 'plugini_external_12345678',
    displayName: 'Example Toolbox',
    description: 'External plugin',
    iconFallback: 'generic',
    category: 'other',
    searchKeywords: [],
    publisher: 'Example Publisher',
    version: '1.2.3',
    managementRevision: 9,
    lifecycleState: 'disabled',
    sourceKind: 'community',
    pinned: false,
    externalPackage: {
      sourceProvenance: {
        kind: 'package_upload',
        upload_id: 'upload_previous_12345678',
        package_sha256: packageHash,
        resolved_at: '2026-07-23T10:00:00Z',
      },
      executionApproval: source.execution_approval,
      updateEligibility: source.update_eligibility,
      securitySummary: source.security_summary,
    },
  };
}

function renderDialog(overrides: Partial<Parameters<typeof ExternalPluginInstallDialog>[0]> = {}) {
  const mount = document.createElement('div');
  document.body.append(mount);
  const inspected = inspection();
  const props = {
    open: true,
    onOpenChange: vi.fn(),
    onInspect: vi.fn(async () => inspected),
    onCommit: vi.fn(async () => committedResult(inspected)),
    onCommitted: vi.fn(async () => undefined),
    ...overrides,
  };
  dispose = render(() => <ExternalPluginInstallDialog {...props} />, mount);
  return props;
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')]
    .find((candidate) => controlText(candidate)?.trim() === label);
  if (!found) throw new Error(`Button not found: ${label}`);
  return found;
}

function sourceAction(): HTMLButtonElement {
  return button(document.querySelector('input[type="file"]') ? 'Review package' : 'Get package');
}

function inputWithPlaceholder(placeholder: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`);
  if (!found) throw new Error(`Input not found: ${placeholder}`);
  return found;
}

function typeInto(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new InputEvent('input', { bubbles: true }));
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('ExternalPluginInstallDialog', () => {
  it.each([true, false])('submits only the access selected on the final review (keep Flower: %s)', async keepFlower => {
    const inspected = { ...inspection(), grantable_permissions: ['agent.conversation.execute', 'workspace.read'] };
    const props = renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click(); await flush();
    const choices = Array.from(document.querySelectorAll<HTMLInputElement>('[data-install-permission-choices] input'));
    expect(choices.map(choice => [choice.value, choice.checked])).toEqual(inspected.grantable_permissions.map(id => [id, true]));
    choices[1]!.click(); if (!keepFlower) choices[0]!.click();
    expect(props.onCommit).not.toHaveBeenCalled();
    button(keepFlower ? 'Install and allow' : 'Install plugin').click(); await flush();
    expect(props.onCommit).toHaveBeenCalledExactlyOnceWith(inspected, expect.any(AbortSignal), keepFlower ? ['agent.conversation.execute'] : []);
  });
  it('installs the exact market package with only the upfront selection', async () => {
    const catalog = { ...OFFICIAL_PLUGIN_CATALOG_SEED[0]!, sourceKind: 'community' as const };
    const item = { inventoryKey: 'catalog:test', pluginID: catalog.pluginID, displayName: catalog.displayName, officialCatalog: catalog } as PluginInventoryItem;
    const inspected = exampleInspection({ security_summary: catalog.installPreview!.security_summary, grantable_permissions: ['metrics.read', 'metrics.execute'] });
    const props = renderDialog({ updateItem: item, sourcePreset: catalog.distribution.installSource, onInspect: vi.fn(async () => inspected) });
    await flush();
    expect(props.onInspect).not.toHaveBeenCalled();
    expect(document.querySelector('[data-plugin-download-preview]')?.textContent).toContain(catalog.installPreview!.release.version);
    document.querySelector<HTMLInputElement>('input[value="metrics.read"]')!.click();
    button('Install and allow').click(); await flush();
    expect(props.onInspect).toHaveBeenCalledOnce();
    expect(props.onInspect).toHaveBeenCalledWith(expect.objectContaining({ expected: expect.objectContaining({ release: expect.objectContaining({ plugin_id: 'github.repo.1289352675.metrics' }) }) }), expect.any(AbortSignal));
    expect(props.onCommit).toHaveBeenCalledExactlyOnceWith(inspected, expect.any(AbortSignal), ['metrics.read']);
  });
  it('requires a fresh decision for newly offered permissions and never preselects them', async () => {
    const catalog = OFFICIAL_PLUGIN_CATALOG_SEED[0]!;
    const inspected = exampleInspection({ grantable_permissions: ['metrics.read', 'extra.permission'] });
    const props = renderDialog({ sourcePreset: catalog.distribution.installSource, onInspect: vi.fn(async () => inspected) });
    document.querySelector<HTMLInputElement>('input[value="metrics.read"]')!.click();
    button('Install and allow').click(); await flush();
    expect(props.onCommit).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLInputElement>('input[value="extra.permission"]')?.checked).toBe(false);
    button('Install and allow').click(); await flush();
    expect(props.onCommit).toHaveBeenCalledExactlyOnceWith(inspected, expect.any(AbortSignal), ['metrics.read']);
  });

  it('does not submit on failed pinned inspection or policy denial', async () => {
    const denied = exampleInspection({ execution_approval: { ...inspection().execution_approval, state: 'policy_blocked' } });
    const catalog = OFFICIAL_PLUGIN_CATALOG_SEED[0]!;
    const inspect = vi.fn().mockRejectedValueOnce(new Error('Package identity mismatch')).mockResolvedValueOnce(denied);
    const props = renderDialog({ sourcePreset: catalog.distribution.installSource, onInspect: inspect });
    button('Install plugin').click(); await flush();
    expect(controlText(document.body)).toContain('Package identity mismatch');
    button('Install plugin').click(); await flush();
    expect(document.querySelector('[data-external-plugin-review][role="alert"]')).not.toBeNull();
    expect(props.onCommit).not.toHaveBeenCalled();
  });

  it('ignores an inspection resolving after the market install was canceled', async () => {
    let finish!: (result: ExternalPluginInspection) => void;
    const transfer = new Promise<ExternalPluginInspection>(resolve => { finish = resolve; });
    const props = renderDialog({ sourcePreset: OFFICIAL_PLUGIN_CATALOG_SEED[0]!.distribution.installSource, retainDownload: true, onInspect: () => transfer });
    button('Install plugin').click();
    button('Cancel').click();
    finish(exampleInspection()); await flush();
    expect(props.onCommit).not.toHaveBeenCalled();
  });

  it('leads with verified author presentation and keeps technical review behind disclosure', async () => {
    const inspected = inspection('automatic');
    inspected.presentation = { default_locale: 'en-US', locales: [{ locale: 'en-US', plugin_name: 'Weather', publisher_name: 'Redeven Official', summary: 'Local weather', description: [], highlights: [], keywords: [], surfaces: [], settings: [] }] };
    inspected.security_summary.network = [{ connector_id: 'forecast', configurable: false, surface_access: [], transport: 'http', scope: 'user', destinations: ['https://api.open-meteo.com'], auth_declared: false, tls_declared: true, method_access: [] }];
    renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/weather.redevplugin');
    sourceAction().click();
    await flush();
    const identity = document.querySelector<HTMLElement>('[data-external-plugin-identity]')!;
    expect(controlText(identity)).toContain('Weather');
    expect(controlText(identity)).toContain('Redeven Official');
    expect(controlText(identity)).not.toContain('com.example.toolbox');
    const review = document.querySelector<HTMLElement>('[data-external-plugin-review-highlights]')!;
    expect(controlText(review)).toContain('api.open-meteo.com');
    expect(controlText(review)).not.toContain('Other access to review');
    expect(document.querySelector('[data-external-plugin-install-outcome]')).toBeNull();
    expect(document.querySelector('[data-install-progress]')?.className).toContain('sr-only');
    expect(document.querySelector('[data-external-plugin-confirmation] span span')).toBeNull();
  });
  it('keeps internal worker details out of the decision while exposing dangerous and unknown effects', async () => {
    const inspected = inspection('automatic');
    const workerMethod = (name: string, effect: 'delete' | 'read', dangerous: boolean) => ({
      method: name, route: { kind: 'worker' as const, worker_id: 'editor' }, effect,
      dangerous, execution: 'sync' as const, preflight_only: false, required_permissions: [],
      confirmation: { mode: 'none' as const, request_hash_fields: [], plan_hash_required: false },
    });
    inspected.security_summary.methods = [
      workerMethod('editor.cache.clear', 'delete', false),
      workerMethod('editor.dangerous', 'read', true),
      { ...workerMethod('editor.future', 'read', false), effect: 'future_effect' as never },
    ];
    renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/editor.redevplugin');
    sourceAction().click();
    await flush();
    const highlights = controlText(document.querySelector('[data-external-plugin-review-highlights]'));
    expect(highlights).not.toContain('Editor cache clear');
    expect(highlights).toContain('Editor dangerous');
    expect(highlights).toContain('Editor future');
    expect(highlights).toContain('extra attention');
    expect(controlText(document.querySelector('[data-external-plugin-report]'))).toContain('editor.cache.clear');
    expect(button('Install plugin').disabled).toBe(true);
  });

  it('omits an empty access section for ordinary application methods', async () => {
    const inspected = inspection('automatic');
    inspected.security_summary.methods = [{
      method: 'editor.selection.read', route: { kind: 'worker', worker_id: 'editor' }, effect: 'read',
      dangerous: false, execution: 'sync', preflight_only: false, required_permissions: [],
      confirmation: { mode: 'none', request_hash_fields: [], plan_hash_required: false },
    }];
    renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/editor.redevplugin');
    sourceAction().click();
    await flush();

    expect(document.querySelector('[data-external-plugin-review-highlights]')).toBeNull();
    expect(controlText(document.querySelector('[data-external-plugin-report]'))).toContain('editor.selection.read');
    expect(button('Install plugin').disabled).toBe(true);
  });

  it('renders author presentation with required empty arrays', async () => {
    const inspected = inspection('automatic');
    inspected.presentation = { default_locale: 'en-US', locales: [{ locale: 'en-US', plugin_name: 'Weather', publisher_name: 'Redeven Official', summary: 'Weather', description: ['Weather'], highlights: [], keywords: ['Weather'], surfaces: [], settings: [] }] };
    renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/weather.redevplugin');
    sourceAction().click();
    await flush();
    expect(controlText(document.querySelector('[data-external-plugin-identity]'))).toContain('Weather');
    expect(document.querySelector('[data-external-plugin-report]')).not.toBeNull();
  });

  it('groups concrete network destinations under one access title', async () => {
    const inspected = inspection('automatic');
    inspected.security_summary.network = ['api.example.com:443', 'search.example.com:443'].map((destination, index) => ({
      connector_id: 'connector-' + index, configurable: false, surface_access: [],
      transport: 'http' as const, scope: 'user' as const, destinations: [destination],
      auth_declared: false, tls_declared: false, method_access: [],
    }));
    renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/weather.redevplugin');
    sourceAction().click();
    await flush();
    const access = controlText(document.querySelector('[data-external-plugin-access-summary]')) ?? '';
    expect(access.match(/Connect to/g)).toHaveLength(1);
    expect(access).toContain('api.example.com:443');
    expect(access).toContain('search.example.com:443');
  });

  it('marks storage, process and background changes on their visible access rows', async () => {
    const previous = inspection('automatic');
    const inspected = inspection('automatic');
    inspected.security_summary.storage = [{
      store_id: 'settings', kind: 'kv', scope: 'user', schema_version: 1,
      quota_bytes: 1024, method_access: [],
    }];
    inspected.security_summary.process = { resource_limits: { output_buffer_bytes: 4096, max_runtime_ms: 1000 }, method_access: [] };
    inspected.security_summary.background = { worker_id: 'sync', strategy: 'on_demand' };
    renderDialog({ updateItem: externalUpdateItem(previous), sourcePreset: { sourceKind: 'package_url', url: 'https://plugins.example.com/toolbox.redevplugin' }, onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();
    const access = document.querySelector('[data-external-plugin-access-summary]')!;
    expect(controlText(access).match(/Added/g)).toHaveLength(3);
    expect(controlText(access)).toContain('Use its own saved data');
    expect(controlText(access)).toContain('Can start local processes');
    expect(controlText(access)).toContain('Can run in the background');
  });

  it('reviews settings-only Surface access before installation', async () => {
    const inspected = inspection('automatic');
    const surface: PluginExternalPackageSecuritySummary['surfaces'][number] = { surface_id: 'preferences.view', kind: 'view' as const, intent: 'primary', label: 'Preferences', entry: 'ui/index.html', settings: ['get', 'patch'] };
    inspected.security_summary.surfaces = [surface];
    const props = renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/preferences.redevplugin');
    sourceAction().click();
    await flush();
    expect(controlText(document.querySelector('[data-external-plugin-access-summary]'))).toContain('Use its own saved data');
    expect(controlText(document.body)).toContain('settings=get, patch');
    expect(props.onCommit).not.toHaveBeenCalled();
  });

  it('marks Surface data access changes on the saved-data row', async () => {
    const previous = inspection('automatic');
    const inspected = inspection('automatic');
    const surface: PluginExternalPackageSecuritySummary['surfaces'][number] = { surface_id: 'notes.view', kind: 'view' as const, intent: 'primary', label: 'Notes', entry: 'ui/index.html', storage: [{ store_id: 'notes', operations: ['get'] }] };
    const store = { store_id: 'notes', kind: 'kv' as const, scope: 'user' as const, schema_version: 1, quota_bytes: 1024, method_access: [] };
    previous.security_summary.storage = inspected.security_summary.storage = [store];
    previous.security_summary.surfaces = [surface];
    inspected.security_summary.surfaces = [{ ...surface, storage: [{ store_id: 'notes', operations: ['get', 'put'] }] }];
    renderDialog({ updateItem: externalUpdateItem(previous), sourcePreset: { sourceKind: 'package_url', url: 'https://plugins.example.com/notes.redevplugin' }, onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/notes.redevplugin');
    sourceAction().click();
    await flush();
    const access = controlText(document.querySelector('[data-external-plugin-access-summary]'));
    expect(access).toContain('Use its own saved data');
    expect(access).toContain('Changed');
    expect(controlText(document.body)).toContain('store_id=notes; operations=get, put');
  });

  it('uses a compact opaque dialog and announces progress without a visual timeline', () => {
    renderDialog();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.className).toContain('max-w-[40rem]');
    expect(dialog.className).toContain('bg-background');
    expect(document.querySelector('[data-install-progress]')?.className).toContain('sr-only');
    expect(controlText(document.querySelector('[data-install-progress]'))).toContain('Step 1 of 4');
    expect(document.querySelector('[data-install-progress-track]')).toBeNull();
  });

  it('provides roving keyboard navigation and labelled source tab panels', async () => {
    renderDialog();
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const panel = document.querySelector<HTMLElement>('[role="tabpanel"]')!;
    expect(tabs).toHaveLength(3);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1]);
    expect(tabs[0].getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0].id);

    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await Promise.resolve();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].tabIndex).toBe(0);
    await vi.waitFor(() => expect(panel.getAttribute('aria-labelledby')).toBe(tabs[1].id));
    expect(document.activeElement).toBe(tabs[1]);

    tabs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await Promise.resolve();
    expect(document.activeElement).toBe(tabs[2]);
    tabs[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    await Promise.resolve();
    expect(document.activeElement).toBe(tabs[0]);
  });

  it('inspects an exact package URL before installation', async () => {
    const props = renderDialog();
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), ' https://plugins.example.com/toolbox.redevplugin ');

    sourceAction().click();
    await flush();

    expect(props.onInspect).toHaveBeenCalledWith({
      sourceKind: 'package_url',
      url: 'https://plugins.example.com/toolbox.redevplugin',
      intent: { action: 'install' },
    }, expect.any(AbortSignal));
  });

  it('requires a credential-free HTTPS package URL and a canonical GitHub repository URL', async () => {
    renderDialog();
    const packageURL = inputWithPlaceholder('https://example.com/plugin.redevplugin');
    typeInto(packageURL, 'http://plugins.example.com/toolbox.redevplugin');
    packageURL.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    expect(packageURL.getAttribute('aria-invalid')).toBe('true');
    expect(sourceAction().disabled).toBe(true);
    expect(controlText(document.body)).toContain('Enter a valid HTTPS package URL');

    document.querySelector<HTMLElement>('#external-plugin-source-tab-github_repository')!.click();
    await vi.waitFor(() => expect(document.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe('external-plugin-source-tab-github_repository'));
    const githubURL = inputWithPlaceholder('https://github.com/owner/repository');
    typeInto(githubURL, 'https://github.com/example/toolbox/releases');
    githubURL.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    expect(githubURL.getAttribute('aria-invalid')).toBe('true');
    expect(sourceAction().disabled).toBe(true);
  });

  it('shows repository slugs while inspecting the exact selected generated identity', async () => {
    const onListRepository = vi.fn(async () => [
      { slug: 'mind-map', plugin_id: 'github.repo.42.mind-map' },
      { slug: 'weather', plugin_id: 'github.repo.42.weather' },
    ]);
    const props = renderDialog({ onListRepository });
    document.querySelector<HTMLElement>('#external-plugin-source-tab-github_repository')!.click();
    await vi.waitFor(() => expect(document.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe('external-plugin-source-tab-github_repository'));
    typeInto(inputWithPlaceholder('https://github.com/owner/repository'), 'https://github.com/example/plugins');
    sourceAction().click();
    await flush();
    const select = document.querySelector<HTMLSelectElement>('select')!;
    expect([...select.options].slice(1).map(option => [option.textContent, option.value])).toEqual([
      ['mind-map', 'github.repo.42.mind-map'],
      ['weather', 'github.repo.42.weather'],
    ]);
    expect(props.onInspect).not.toHaveBeenCalled();
    select.value = 'github.repo.42.weather';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    sourceAction().click();
    await flush();
    expect(props.onInspect).toHaveBeenCalledWith(expect.objectContaining({
      sourceKind: 'github_repository',
      url: 'https://github.com/example/plugins',
      pluginID: 'github.repo.42.weather',
    }), expect.any(AbortSignal));
    expect(onListRepository).toHaveBeenCalledTimes(1);
  });

  it('inspects a GitHub repository with an optional exact release tag', async () => {
    const props = renderDialog();
    document.querySelector<HTMLElement>('#external-plugin-source-tab-github_repository')!.click();
    await vi.waitFor(() => expect(document.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe('external-plugin-source-tab-github_repository'));
    typeInto(inputWithPlaceholder('https://github.com/owner/repository'), 'https://github.com/example/toolbox');
    typeInto(inputWithPlaceholder('Latest eligible release'), ' v1.2.3 ');

    sourceAction().click();
    await flush();

    expect(props.onInspect).toHaveBeenCalledWith({
      sourceKind: 'github_repository',
      url: 'https://github.com/example/toolbox',
      tag: 'v1.2.3',
      intent: { action: 'install' },
    }, expect.any(AbortSignal));
  });

  it.each([
    [
      new PluginPlatformRequestError(
        'PLUGIN_PACKAGE_INVALID',
        'Package at https://user:secret@plugins.example.com/bad.redevplugin?token=top-secret#fragment is invalid',
      ),
      'PLUGIN_PACKAGE_INVALID',
      'Use a valid, compatible ReDevPlugin package',
    ],
    [
      new PluginPlatformRequestError('PLUGIN_ACTION_DENIED', 'This release source is blocked by policy'),
      'PLUGIN_ACTION_DENIED',
      'blocked by environment policy',
    ],
    [
      new PluginTransportError('Plugin package request failed', new TypeError('offline')),
      undefined,
      'Check the network connection and source availability',
    ],
  ] as const)('preserves safe inspection error evidence and gives a recovery action', async (inspectionError, code, recovery) => {
    renderDialog({ onInspect: vi.fn(async () => { throw inspectionError; }) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();

    const copy = controlText(document.body) ?? '';
    if (code) expect(copy).toContain(code);
    expect(copy).toContain(recovery);
    expect(copy).not.toContain('user:secret');
    expect(copy).not.toContain('top-secret');
    expect(copy).not.toContain('#fragment');
    const technicalDetails = document.querySelector<HTMLDetailsElement>('[role="alert"] details');
    expect(technicalDetails?.open).toBe(false);
  });

  it('requires a selected local package and sends the exact File for inspection', async () => {
    const props = renderDialog();
    document.querySelector<HTMLElement>('#external-plugin-source-tab-package_upload')!.click();
    await vi.waitFor(() => expect(document.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe('external-plugin-source-tab-package_upload'));
    expect(sourceAction().disabled).toBe(true);

    const upload = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['package'], 'toolbox.redevplugin', { type: 'application/vnd.redevplugin.package+zip' });
    Object.defineProperty(upload, 'files', { configurable: true, value: [file] });
    upload.dispatchEvent(new Event('change', { bubbles: true }));
    expect(sourceAction().disabled).toBe(false);
    expect(controlText(document.querySelector('[data-external-plugin-selected-file]'))).toContain('toolbox.redevplugin');
    expect(controlText(document.querySelector('[data-external-plugin-selected-file]'))).toContain('7 B');

    const remove = document.querySelector<HTMLButtonElement>('button[aria-label="Delete"]')!;
    remove.click();
    expect(sourceAction().disabled).toBe(true);

    Object.defineProperty(upload, 'files', { configurable: true, value: [file] });
    upload.dispatchEvent(new Event('change', { bubbles: true }));

    sourceAction().click();
    await flush();

    expect(props.onInspect).toHaveBeenCalledWith({
      sourceKind: 'package_upload',
      file,
      intent: { action: 'install' },
    }, expect.any(AbortSignal));
  });

  it.each(['manual', 'automatic'] as const)(
    'requires exact review before committing an install in %s update mode',
    async (mode) => {
      const inspected = inspection(mode);
      const props = renderDialog({
        onInspect: vi.fn(async () => inspected),
        onCommit: vi.fn(async () => committedResult(inspected)),
      });
      typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
      sourceAction().click();
      await flush();

      const install = button('Install plugin');
      expect(install.disabled).toBe(true);
      expect(controlText(document.body)).toContain(confirmationDigest);
      const confirmation = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      expect(confirmation.disabled).toBe(false);
      expect(confirmation.closest('footer')).not.toBeNull();
      expect(confirmation.closest('[data-external-plugin-confirmation-region]')).not.toBeNull();
      expect(confirmation.closest('label')?.className).toContain('min-h-[46px]');
      confirmation.click();
      expect(install.disabled).toBe(false);

      install.click();
      await flush();
      expect(props.onCommit).toHaveBeenCalledWith(inspected, expect.any(AbortSignal), []);
    },
  );

  it('explains why exact-package confirmation is required without exposing approval jargon', async () => {
    const inspected = inspection('manual', 'pending');
    inspected.execution_approval.reason_codes = ['explicit_user_confirmation'];
    renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');

    sourceAction().click();
    await flush();

    const trustReview = document.querySelector<HTMLElement>('[data-external-plugin-review]')!;
    const confirmation = document.querySelector<HTMLElement>('[data-external-plugin-confirmation]')!;
    expect(controlText(trustReview)).toContain('Declared access');
    expect(controlText(trustReview)).not.toContain('signature');
    expect(controlText(trustReview)).not.toContain('Update mode');
    expect(controlText(trustReview)).not.toContain('Waiting for your approval');
    expect(controlText(trustReview)).not.toContain('execution_approval=pending');
    expect(controlText(trustReview)).not.toContain('explicit_user_confirmation');
    const report = document.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    expect(report.open).toBe(false);
    expect(controlText(report)).toContain('execution_approval=pending');
    expect(controlText(report)).toContain('explicit_user_confirmation');
    expect(controlText(report)).toContain(inspected.inspection_id);
    expect(controlText(report)).toContain(inspected.expires_at);
    expect(controlText(report)).toContain('action=install');
    expect(document.activeElement).toBe(trustReview.querySelector('[data-external-plugin-review-heading]'));
    expect(confirmation.querySelector('input[type="checkbox"]')).not.toBeNull();
    expect(controlText(confirmation)).toBe('I confirm this installation');
    expect(confirmation.querySelector('span span')).toBeNull();
    expect(controlText(confirmation)).not.toContain(confirmationDigest);
    expect(controlText(report)).toContain(confirmationDigest);
    button('Back').click();
    await flush();
    expect(document.activeElement).toBe(inputWithPlaceholder('https://example.com/plugin.redevplugin'));
  });

  it.each(['pending', 'user_approved', 'policy_approved'] as const)(
    'requires exact-package confirmation when execution approval is %s',
    async (approvalState) => {
      const inspected = inspection('automatic', approvalState);
      renderDialog({ onInspect: vi.fn(async () => inspected) });
      typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
      sourceAction().click();
      await flush();

      expect(document.querySelector('[data-external-plugin-confirmation]')).not.toBeNull();
      expect(button('Install plugin').disabled).toBe(true);
      const report = document.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
      expect(controlText(report)).toContain(`execution_approval=${approvalState}`);
    },
  );

  it('presents one concise access-impact summary and keeps raw methods in the report', async () => {
    const inspected = inspection('manual');
    const method = (name: string, effect: 'read' | 'write' | 'execute' | 'delete' | 'admin', dangerous = false, preflightOnly = false) => ({
      method: name,
      route: { kind: 'capability' as const, binding_id: 'workspace-v1', target_method: name },
      effect,
      execution: 'sync' as const,
      dangerous,
      preflight_only: preflightOnly,
      required_permissions: [] as string[],
      confirmation: { mode: 'none' as const, request_hash_fields: [] as string[], plan_hash_required: false },
    });
    inspected.security_summary.permissions = [];
    inspected.security_summary.methods = [
      method('workspace.inspect', 'read', true),
      method('workspace.write', 'write'),
      method('workspace.run', 'execute', false, true),
      method('workspace.remove', 'delete'),
      method('workspace.admin', 'admin'),
      { ...method('workspace.future', 'admin'), effect: 'future_effect' as never },
    ];
    renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();

    const summary = document.querySelector<HTMLElement>('[data-external-plugin-access-summary]')!;
    const operations = document.querySelector<HTMLElement>('[data-external-plugin-declared-operations]')!;
    for (const label of ['View information', 'Change content', 'Run actions', 'Delete content', 'Administrative control', 'Other high-attention operations']) {
      expect(controlText(operations)).toContain(label);
    }
    expect(controlText(document.querySelector('[data-external-plugin-review-highlights]'))).toContain('1 operation needs extra attention');
    expect(controlText(operations)).toContain('1 operation is limited to preflight checks');
    expect(controlText(summary)).toContain('Workspace inspect');
    expect(controlText(summary)).not.toContain('effect=');
    const report = document.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    expect(controlText(report)).toContain('workspace.inspect');
    expect(controlText(report)).toContain('effect=read');
    expect(controlText(report)).toContain('workspace.future');
    expect(controlText(report)).toContain('effect=future_effect');
  });

  it('distinguishes no declarations from standard declarations without claiming safety', async () => {
    renderDialog({ onInspect: vi.fn(async () => inspection('manual')) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/empty.redevplugin');
    sourceAction().click();
    await flush();
    expect(controlText(document.querySelector('[data-external-plugin-review-highlights]')))
      .toContain('declares no plugin capabilities or access');

    dispose?.();
    document.body.innerHTML = '';
    const standard = inspection('manual');
    standard.security_summary.permissions = [{ permission_id: 'workspace.read', methods: ['workspace.list'], required: true, effects: ['read'] }];
    renderDialog({ onInspect: vi.fn(async () => standard) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/standard.redevplugin');
    sourceAction().click();
    await flush();
    const highlights = controlText(document.querySelector('[data-external-plugin-review-highlights]')) ?? '';
    expect(highlights).toContain('Workspace read');
    expect(highlights).not.toContain('Protected access');
    expect(highlights).not.toContain('Methods');
    expect(highlights).not.toContain('safe');
    expect(controlText(document.querySelector('[data-external-plugin-report]'))).toContain('workspace.read');
  });

  it('identifies standard added access by category before the full report', async () => {
    const previous = inspection('manual');
    const updateItem = externalUpdateItem(previous);
    const inspected = inspection('manual');
    inspected.intent = {
      action: 'update',
      plugin_instance_id: updateItem.pluginInstanceID,
      expected_management_revision: updateItem.managementRevision,
    };
    inspected.version = '1.2.4';
    inspected.security_summary.permissions = [{ permission_id: 'workspace.read', methods: ['workspace.list'], required: true, effects: ['read'] }];
    renderDialog({ updateItem, onInspect: vi.fn(async () => inspected) });

    const upload = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['new package'], 'toolbox-1.2.4.redevplugin');
    Object.defineProperty(upload, 'files', { configurable: true, value: [file] });
    upload.dispatchEvent(new Event('change', { bubbles: true }));
    sourceAction().click();
    await flush();

    const requestedPermissions = document.querySelector<HTMLElement>('[data-external-plugin-requested-permissions]')!;
    expect(controlText(requestedPermissions)).toContain('Workspace read');
    expect(controlText(requestedPermissions)).not.toContain('Protected access');
    expect(controlText(requestedPermissions)).toContain('Added');
    expect(document.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')?.open).toBe(false);
  });

  it('discloses every security declaration and highlights update deltas before confirmation', async () => {
    const inspected = inspection('manual');
    inspected.source_provenance = {
      kind: 'package_url',
      source_origin: 'https://plugins.example.com',
      source_path: '/toolbox.redevplugin',
      redirect_chain: [
        { origin: 'https://downloads.example.com', path: '/releases/toolbox.redevplugin' },
      ],
      package_sha256: packageHash,
      resolved_at: '2026-07-24T10:00:00Z',
    };
    inspected.security_summary = {
      summary_sha256: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      permissions: [{ permission_id: 'workspace.read', methods: ['workspace.list'], required: true, effects: ['read'] }],
      methods: [{
        method: 'workspace.list',
        route: { kind: 'capability', binding_id: 'workspace-v1', target_method: 'files.list' },
        effect: 'read',
        execution: 'sync',
        dangerous: false,
        preflight_only: false,
        required_permissions: ['workspace.read'],
        confirmation: { mode: 'none', request_hash_fields: [], plan_hash_required: false },
      }],
      capability_contracts: [{
        binding_id: 'workspace-v1',
        capability_id: 'redeven.workspace',
        capability_version: '1.0.0',
        contract_sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      }],
      workers: [{
        worker_id: 'indexer',
        artifact: 'workers/indexer.wasm',
        mode: 'job',
        scope: 'environment',
        memory_limit_bytes: 67108864,
        idle_timeout_ms: 30000,
      }],
      network: [{
        connector_id: 'github-api',
        configurable: false, surface_access: [],
        transport: 'http',
        scope: 'user',
        destinations: ['api.github.com:443'],
        auth_declared: true,
        tls_declared: true,
        method_access: [{ method: 'github.repositories', operations: ['http'], http_methods: ['GET'] }],
      }],
      storage: [{
        store_id: 'index',
        kind: 'sqlite',
        scope: 'environment',
        quota_bytes: 10485760,
        schema_version: 2,
        method_access: [{ method: 'workspace.list', operations: ['query'] }],
      }],
      secret_refs: [{ setting_key: 'github_token', secret_ref: 'github.token', scope: 'user' }],
      core_actions: [{ method: 'shell.open', action_id: 'redeven.shell.open', effect: 'execute' }],
      intents: [{ intent_id: 'open-repository', method: 'workspace.list' }],
      surfaces: [{
        surface_id: 'toolbox.main',
        kind: 'view',
        intent: 'primary',
        label: 'Toolbox',
        entry: 'ui/index.html',
        default_size: { width: 960, height: 640 },
      }],
    };
    const previousSummary: PluginExternalPackageSecuritySummary = {
      ...inspected.security_summary,
      permissions: [{ permission_id: 'workspace.write', methods: ['workspace.write'], required: true, effects: ['write'] }],
      network: [{
        ...inspected.security_summary.network[0],
        destinations: ['legacy.example.com:443'],
      }],
    };
    const updateItem = {
      inventoryKey: 'instance:plugini_external_12345678',
      pluginID: inspected.plugin_id,
      pluginInstanceID: 'plugini_external_12345678',
      displayName: 'Example Toolbox',
      description: 'External plugin',
      iconFallback: 'generic',
      category: 'other',
      searchKeywords: [],
      publisher: 'Example Publisher',
      version: '1.2.2',
      managementRevision: 9,
      lifecycleState: 'disabled',
      sourceKind: 'community',
      pinned: false,
      externalPackage: {
        sourceProvenance: inspected.source_provenance,
        executionApproval: inspected.execution_approval,
        updateEligibility: inspected.update_eligibility,
        securitySummary: previousSummary,
      },
    } satisfies PluginInventoryItem;
    renderDialog({ updateItem, onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();

    const copy = controlText(document.body) ?? '';
    for (const expected of [
      'workspace.read',
      'route=kind=capability; binding_id=workspace-v1; target_method=files.list',
      'redeven.workspace@1.0.0',
      'workers/indexer.wasm',
      'api.github.com:443',
      'quota_bytes=10485760',
      'github.token',
      'redeven.shell.open',
      'open-repository',
      'toolbox.main',
      'workspace.write',
      'legacy.example.com:443',
      'https://plugins.example.com/toolbox.redevplugin',
      'https://downloads.example.com/releases/toolbox.redevplugin',
      inspected.security_summary.summary_sha256,
    ]) {
      expect(copy).toContain(expected);
    }
    expect(copy).toContain('This update changes the plugin\'s declared access');
    expect(copy).toContain('Added');
    expect(copy).toContain('Changed');
    expect(copy).toContain('Removed');
    expect(copy).toContain('Previous');
    const report = document.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    const highlights = document.querySelector<HTMLElement>('[data-external-plugin-review-highlights]')!;
    expect(report.open).toBe(false);
    expect(controlText(report.querySelector('summary'))).toContain('3 changes');
    expect(controlText(highlights)).toContain('Connect to');
    expect(controlText(highlights)).toContain('api.github.com:443');
    expect(controlText(highlights)).toContain('Changed');
    const declarations = document.querySelectorAll<HTMLDetailsElement>('[data-external-plugin-security-declarations] > details');
    expect(declarations.length).toBeGreaterThan(0);
    const declarationFor = (category: string) => [...declarations]
      .find((details) => controlText(details.querySelector('summary'))?.includes(category));
    expect(declarationFor('Permissions')?.open).toBe(true);
    expect(declarationFor('Network rules')?.open).toBe(true);
    expect(declarationFor('Storage')?.open).toBe(false);
  });

  it('explains declared capability purposes before collapsed technical evidence', async () => {
    const inspected = inspection('manual');
    inspected.security_summary = {
      ...inspected.security_summary,
      permissions: [{ permission_id: 'workspace.read', methods: ['workspace.list'], required: true, effects: ['read'] }],
      network: [{
        connector_id: 'github-api',
        configurable: false, surface_access: [],
        transport: 'http',
        scope: 'user',
        destinations: ['api.github.com:443'],
        auth_declared: true,
        tls_declared: true,
        method_access: [{ method: 'github.repositories', operations: ['http'], http_methods: ['GET'] }],
      }],
    };
    renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();

    const highlights = document.querySelector<HTMLElement>('[data-external-plugin-review-highlights]')!;
    expect(controlText(highlights)).toContain('Connect to');
    expect(controlText(highlights)).toContain('api.github.com:443');
    expect(controlText(highlights)).toContain('Workspace read');
    expect(controlText(highlights)).not.toContain('Protected access');
    const report = document.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    expect(report.open).toBe(false);
    expect(controlText(report)).toContain('Permissions declared by this package');
    expect(controlText(report)).toContain('declared external destinations');
    expect(controlText(report)).toContain('Review the access requested by this package');
    expect(controlText(report)).not.toContain('A fresh installation grants');
    const permissionDisclosure = [...document.querySelectorAll<HTMLDetailsElement>('[data-external-plugin-security-declarations] > details')]
      .find((details) => controlText(details.querySelector('summary'))?.includes('Permissions'));
    expect(permissionDisclosure?.open).toBe(false);
    expect(controlText(permissionDisclosure?.querySelector('summary'))).not.toContain('workspace.read');
    expect(controlText(permissionDisclosure?.querySelector('code'))).toBe('workspace.read');
  });

  it.each([
    ['manual', 'policy_blocked'],
  ] as const)('blocks commit only for %s policy approval %s', async (mode, approvalState) => {
    const inspected = inspection(mode, approvalState);
    if (approvalState === 'policy_blocked') {
      inspected.execution_approval.reason_codes = ['enterprise_source_policy'];
    }
    const props = renderDialog({ onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();

    expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')).toBeNull();
    expect([...document.querySelectorAll('button')].some((candidate) => controlText(candidate)?.trim() === 'Install plugin')).toBe(false);
    if (approvalState === 'policy_blocked') {
      expect(controlText(document.body)).toContain('Blocked by environment policy');
      expect(controlText(document.body)).toContain('enterprise_source_policy');
      const blockedDecision = document.querySelector<HTMLElement>('[role="alert"]')!;
      const report = document.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
      expect(controlText(blockedDecision)).not.toContain('enterprise_source_policy');
      expect(report.open).toBe(false);
      expect(controlText(report)).toContain('enterprise_source_policy');
    }
    expect(props.onCommit).not.toHaveBeenCalled();
  });

  it('keeps the exact inspection and offers reconciliation after an unknown commit outcome', async () => {
    const inspected = inspection('manual');
    const committed = committedResult(inspected);
    const onCommit = vi.fn()
      .mockRejectedValueOnce(new Error('query transport unavailable'))
      .mockResolvedValueOnce(committed);
    const onOpenChange = vi.fn();
    renderDialog({ onInspect: vi.fn(async () => inspected), onCommit, onOpenChange });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    button('Install plugin').click();
    await flush();

    expect(controlText(document.body)).toContain('Installation status could not be confirmed');
    expect(controlText(document.body)).toContain(confirmationDigest);
    expect([...document.querySelectorAll('button')].some((candidate) => controlText(candidate)?.trim() === 'Back')).toBe(false);
    expect([...document.querySelectorAll('button')].some((candidate) => controlText(candidate)?.trim() === 'Cancel')).toBe(false);
    (document.querySelector('[data-dialog-dismiss]') as HTMLButtonElement).click();
    expect(onOpenChange).not.toHaveBeenCalled();
    button('Retry').click();
    await flush();
    expect(onCommit).toHaveBeenNthCalledWith(2, inspected, expect.any(AbortSignal), []);
  });

  it('distinguishes a confirmed not-committed failure from an unknown outcome', async () => {
    const inspected = inspection('manual');
    const onCommit = vi.fn(async () => {
      throw new PluginTransportError('request was not sent', new TypeError('offline'), 'not_committed');
    });
    renderDialog({ onInspect: vi.fn(async () => inspected), onCommit });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    button('Install plugin').click();
    await flush();

    expect(controlText(document.body)).toContain('The plugin could not be installed');
    expect(controlText(document.body)).not.toContain('Installation status could not be confirmed');
    expect(button('Install plugin')).toBeTruthy();
    expect([...document.querySelectorAll('button')].some((candidate) => controlText(candidate)?.trim() === 'Retry')).toBe(false);
  });

  it('cannot close during commit and refreshes inventory after a successful result', async () => {
    const inspected = inspection('manual');
    let resolveCommit!: (result: ExternalPluginCommitResult) => void;
    const onCommit = vi.fn(() => new Promise<ExternalPluginCommitResult>((resolve) => { resolveCommit = resolve; }));
    const onOpenChange = vi.fn();
    const onCommitted = vi.fn(async () => undefined);
    renderDialog({ onInspect: vi.fn(async () => inspected), onCommit, onOpenChange, onCommitted });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    button('Install plugin').click();
    await flush();

    (document.querySelector('[data-dialog-dismiss]') as HTMLButtonElement).click();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(controlText(document.body)).toContain('Completing installation...');

    const result = committedResult(inspected);
    resolveCommit(result);
    await flush();
    expect(onCommitted).toHaveBeenCalledWith(result);
    expect(controlText(document.body)).toContain('Example Toolbox was installed');
    expect([...document.querySelectorAll('button')]
      .some((candidate) => controlText(candidate)?.trim() === 'Review required permissions')).toBe(false);
    expect(button('Close')).toBeTruthy();
  });

  it('keeps a committed install terminal when the inventory refresh callback fails', async () => {
    const inspected = inspection('manual');
    const committed = committedResult(inspected);
    const onCommit = vi.fn(async () => committed);
    const onCommitted = vi.fn()
      .mockRejectedValueOnce(new Error('inventory refresh failed'))
      .mockResolvedValueOnce(undefined);
    renderDialog({ onInspect: vi.fn(async () => inspected), onCommit, onCommitted });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    button('Install plugin').click();
    await flush();

    expect(onCommit).toHaveBeenCalledOnce();
    expect(onCommitted).toHaveBeenCalledWith(committed);
    expect(controlText(document.body)).toContain('Example Toolbox was installed');
    expect(controlText(document.body)).toContain('Installation completed, but the plugin list could not be refreshed');
    expect([...document.querySelectorAll('button')].some((candidate) => controlText(candidate)?.trim() === 'Install plugin')).toBe(false);
    expect([...document.querySelectorAll('button')].some((candidate) => controlText(candidate)?.trim() === 'Review required permissions')).toBe(false);
    button('Refresh plugins').click();
    await flush();
    expect(onCommitted).toHaveBeenNthCalledWith(2, committed);
    expect([...document.querySelectorAll('button')]
      .some((candidate) => controlText(candidate)?.trim() === 'Review required permissions')).toBe(false);
    expect(button('Close')).toBeTruthy();
  });

  it('requires a fresh inspection after the current inspection reaches failed terminal state', async () => {
    const inspected = inspection('manual');
    const onCommit = vi.fn(async () => {
      throw new ExternalPackageInspectionTerminalError('inspect again');
    });
    renderDialog({ onInspect: vi.fn(async () => inspected), onCommit });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    button('Install plugin').click();
    await flush();

    expect(onCommit).toHaveBeenCalledOnce();
    expect(sourceAction().disabled).toBe(false);
    expect([...document.querySelectorAll('button')]
      .some((candidate) => controlText(candidate)?.trim() === 'Install plugin')).toBe(false);
    expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')).toBeNull();
  });

  it('starts an upload update from a fresh file selection and inspection bound to the installed revision', async () => {
    const updateItem = externalUpdateItem();
    const inspectionBase = inspection('automatic', 'user_approved');


    inspectionBase.execution_approval.approved_at = '2026-07-24T10:01:00Z';
    const nextInspection = {
      ...inspectionBase,
      intent: {
        action: 'update' as const,
        plugin_instance_id: updateItem.pluginInstanceID,
        expected_management_revision: updateItem.managementRevision,
      },
    };
    const props = renderDialog({
      updateItem,
      onInspect: vi.fn(async () => nextInspection),
    });

    expect(document.querySelector<HTMLInputElement>('input[type="file"]')?.files).toHaveLength(0);
    expect(sourceAction().disabled).toBe(true);
    expect(controlText(document.body)).not.toContain(confirmationDigest);

    const upload = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['new package'], 'toolbox-1.2.4.redevplugin');
    Object.defineProperty(upload, 'files', { configurable: true, value: [file] });
    upload.dispatchEvent(new Event('change', { bubbles: true }));
    sourceAction().click();
    await flush();

    expect(props.onInspect).toHaveBeenCalledWith({
      sourceKind: 'package_upload',
      file,
      intent: {
        action: 'update',
        plugin_instance_id: 'plugini_external_12345678',
        expected_management_revision: 9,
        allow_source_change: false,
      },
    }, expect.any(AbortSignal));
    expect(controlText(document.body)).toContain(confirmationDigest);
    const identity = document.querySelector<HTMLElement>('[data-external-plugin-identity]')!;
    const report = document.querySelector<HTMLDetailsElement>('[data-external-plugin-report]')!;
    const hashes = document.querySelector<HTMLElement>('[data-external-plugin-hashes]')!;
    expect(controlText(identity)).not.toContain(packageHash);
    expect(report.open).toBe(false);
    expect(controlText(hashes)).toContain(packageHash);
    expect(controlText(hashes)).toContain(manifestHash);
    expect(controlText(hashes)).toContain(entriesHash);
    expect(controlText(report)).toContain('approved_at=2026-07-24T10:01:00Z');
  });

  it('uses update-specific copy for progress, unknown reconciliation, and completion', async () => {
    const updateItem = externalUpdateItem();
    const inspected = {
      ...inspection(),
      version: '1.2.4',
      intent: {
        action: 'update' as const,
        plugin_instance_id: updateItem.pluginInstanceID!,
        expected_management_revision: updateItem.managementRevision!,
      },
    };
    let resolveCommit!: (result: ExternalPluginCommitResult) => void;
    const onCommit = vi.fn()
      .mockRejectedValueOnce(new Error('query transport unavailable'))
      .mockImplementationOnce(() => new Promise<ExternalPluginCommitResult>((resolve) => { resolveCommit = resolve; }));
    renderDialog({ updateItem, onInspect: vi.fn(async () => inspected), onCommit });

    const upload = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(upload, 'files', { configurable: true, value: [new File(['update'], 'toolbox-1.2.4.redevplugin')] });
    upload.dispatchEvent(new Event('change', { bubbles: true }));
    sourceAction().click();
    await flush();
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    button('Update plugin').click();
    await flush();

    expect(controlText(document.body)).toContain('Update status could not be confirmed');
    expect(controlText(document.body)).not.toContain('Installation status could not be confirmed');
    button('Retry').click();
    await flush();
    expect(controlText(document.body)).toContain('Completing update...');
    expect(controlText(document.body)).not.toContain('Completing installation...');
    resolveCommit(committedResult(inspected));
    await flush();
    expect(controlText(document.body)).toContain('Example Toolbox was updated');
    expect(controlText(document.body)).not.toContain('Example Toolbox was installed');
  });

  it('does not submit an update when the exact package is already installed', async () => {
    const updateItem = externalUpdateItem();
    const inspected = {
      ...inspection(),
      intent: {
        action: 'update' as const,
        plugin_instance_id: updateItem.pluginInstanceID,
        expected_management_revision: updateItem.managementRevision,
      },
    };
    const onCommit = vi.fn(async () => committedResult(inspected));
    renderDialog({ updateItem, onInspect: vi.fn(async () => inspected), onCommit });
    const upload = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(upload, 'files', { configurable: true, value: [new File(['same'], 'toolbox-1.2.3.redevplugin')] });
    upload.dispatchEvent(new Event('change', { bubbles: true }));
    sourceAction().click();
    await flush();

    expect(controlText(document.querySelector('[data-external-plugin-identity]'))).toContain('This exact package is already installed; no update is needed · v1.2.3');
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Update Example Toolbox');
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('warns when the same version resolves to different package content', async () => {
    const updateItem = externalUpdateItem();
    const differentHash = 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const inspected = inspection();
    inspected.intent = {
      action: 'update',
      plugin_instance_id: updateItem.pluginInstanceID,
      expected_management_revision: updateItem.managementRevision,
    };
    inspected.inspected_hashes.package_sha256 = differentHash;
    inspected.source_provenance = { ...inspected.source_provenance, package_sha256: differentHash };
    renderDialog({ updateItem, onInspect: vi.fn(async () => inspected) });
    const upload = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(upload, 'files', { configurable: true, value: [new File(['different'], 'toolbox-1.2.3.redevplugin')] });
    upload.dispatchEvent(new Event('change', { bubbles: true }));
    sourceAction().click();
    await flush();

    expect(controlText(document.querySelector('[data-external-plugin-identity]'))).toContain('Same version, different package · v1.2.3');
    expect([...document.querySelectorAll('button')].some((element) => controlText(element) === 'Replace with inspected package')).toBe(false);
    expect(controlText(document.body)).not.toContain('latest version');
  });

  it('does not claim a package match when the installed hash is unavailable', async () => {
    const updateItem = { ...externalUpdateItem(), externalPackage: undefined };
    const inspected = inspection();
    inspected.intent = {
      action: 'update',
      plugin_instance_id: updateItem.pluginInstanceID,
      expected_management_revision: updateItem.managementRevision,
    };
    renderDialog({ updateItem, onInspect: vi.fn(async () => inspected) });
    typeInto(inputWithPlaceholder('https://example.com/plugin.redevplugin'), 'https://plugins.example.com/toolbox.redevplugin');
    sourceAction().click();
    await flush();

    expect(controlText(document.querySelector('[data-external-plugin-identity]'))).toContain('Same version, package match unknown · v1.2.3');
    expect([...document.querySelectorAll('button')].some((element) => controlText(element) === 'Install inspected package')).toBe(false);
  });

  it('retains Host-managed enabled state and existing grants during update', async () => {
    const updateItem = { ...externalUpdateItem(), lifecycleState: 'enabled' as const };
    const inspected = inspection();
    inspected.version = '1.2.4';
    inspected.intent = {
      action: 'update',
      plugin_instance_id: updateItem.pluginInstanceID,
      expected_management_revision: updateItem.managementRevision,
    };
    const result = committedResult(inspected);
    result.plugin!.enable_state = 'enabled';
    renderDialog({ updateItem, onInspect: vi.fn(async () => inspected), onCommit: vi.fn(async () => result) });
    const upload = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(upload, 'files', { configurable: true, value: [new File(['update'], 'toolbox-1.2.4.redevplugin')] });
    upload.dispatchEvent(new Event('change', { bubbles: true }));
    sourceAction().click();
    await flush();

    const reviewFacts = document.querySelector<HTMLElement>('[data-external-plugin-install-outcome]')!;
    expect(reviewFacts).toBeNull();
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    button('Update plugin').click();
    await flush();
    const completionFacts = document.querySelector<HTMLElement>('[data-external-plugin-install-outcome]')!;
    expect(controlText(completionFacts)).not.toContain('Granted');
    expect(controlText(completionFacts)).not.toContain('Disabled');
    expect(controlText(completionFacts)).toContain('Updates require a new review');
  });

  it('checks the latest eligible GitHub release instead of pinning the previously resolved tag', async () => {
    const inspected = inspection();
    const updateItem = {
      inventoryKey: 'instance:plugini_external_12345678',
      pluginID: inspected.plugin_id,
      pluginInstanceID: 'plugini_external_12345678',
      displayName: 'Example Toolbox',
      description: 'External plugin',
      iconFallback: 'generic',
      category: 'other',
      searchKeywords: [],
      publisher: 'Example Publisher',
      version: '1.2.3',
      managementRevision: 9,
      lifecycleState: 'disabled',
      sourceKind: 'community',
      pinned: false,
      externalPackage: {
        sourceProvenance: {
          kind: 'github_repository' as const,
          repository_id: '123',
          release_id: '456',
          asset_id: '789',
          repository_url: 'https://github.com/example/toolbox',
          owner: 'example',
          repository: 'toolbox',
          resolved_commit_sha: '0123456789abcdef0123456789abcdef01234567',
          release_tag: 'v1.2.3',
          asset_name: 'toolbox.redevplugin',
          package_sha256: packageHash,
          resolved_at: '2026-07-24T10:00:00Z',
        },
        executionApproval: inspected.execution_approval,
        updateEligibility: inspected.update_eligibility,
        securitySummary: inspected.security_summary,
      },
    } satisfies PluginInventoryItem;
    const props = renderDialog({ updateItem });

    expect(inputWithPlaceholder('https://github.com/owner/repository').value).toBe('https://github.com/example/toolbox');
    expect(inputWithPlaceholder('Latest eligible release').value).toBe('');
    sourceAction().click();
    await flush();
    expect(props.onInspect).toHaveBeenCalledWith(expect.objectContaining({
      sourceKind: 'github_repository',
      url: 'https://github.com/example/toolbox',
      tag: undefined,
    }), expect.any(AbortSignal));
  });

  it('requires the package URL again because stored provenance has no query string', () => {
    const inspected = inspection();
    const updateItem = {
      inventoryKey: 'instance:plugini_external_12345678',
      pluginID: inspected.plugin_id,
      pluginInstanceID: 'plugini_external_12345678',
      displayName: 'Example Toolbox',
      description: 'External plugin',
      iconFallback: 'generic',
      category: 'other',
      searchKeywords: [],
      publisher: 'Example Publisher',
      version: '1.2.3',
      managementRevision: 9,
      lifecycleState: 'disabled',
      sourceKind: 'community',
      pinned: false,
      externalPackage: {
        sourceProvenance: {
          kind: 'package_url' as const,
          source_origin: 'https://plugins.example.com',
          source_path: '/toolbox.redevplugin',
          redirect_chain: [],
          package_sha256: packageHash,
          resolved_at: '2026-07-24T10:00:00Z',
        },
        executionApproval: inspected.execution_approval,
        updateEligibility: inspected.update_eligibility,
        securitySummary: inspected.security_summary,
      },
    } satisfies PluginInventoryItem;

    renderDialog({ updateItem });

    expect(inputWithPlaceholder('https://example.com/plugin.redevplugin').value).toBe('');
    expect(sourceAction().disabled).toBe(true);
    expect(controlText(document.body)).not.toContain('version=1.2.4');
  });
});

// jsdom does not implement browser scrolling used by the shared Tabs.
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
});
