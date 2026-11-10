import { beforeEach, expect, it, vi } from 'vitest';
import type { PluginPermissionRequirements } from '@floegence/redevplugin-ui';
import type { ReDevPluginRecord } from './pluginTypes';
import { loadAuthorSettingsAvailability } from './pluginSettingsAvailability';

const api = vi.hoisted(() => ({ identity: vi.fn(), client: vi.fn(), catalog: vi.fn(), requirements: vi.fn() }));
vi.mock('./pluginAuthorApi', () => ({ authorPreviewIdentity: api.identity, createAuthorPlatformClient: api.client }));
const record: ReDevPluginRecord = {
  plugin_instance_id: 'preview-a', publisher_id: 'example', plugin_id: 'tools', version: '1.0.0', active_fingerprint: 'a'.repeat(64),
  package_hash: 'a'.repeat(64), manifest_hash: 'b'.repeat(64), entries_hash: 'c'.repeat(64),
  automatic_updates: false, enable_state: 'enabled', policy_revision: 1, management_revision: 2, revoke_epoch: 0,
  action_state: { can_open: true, can_enable: false, can_disable: true, can_uninstall: true },
  installed_at: '2026-11-09T00:00:00Z', updated_at: '2026-11-09T00:00:00Z', package_entries: [],
  manifest: { schema_version: 'redevplugin.manifest.v9', publisher: { publisher_id: 'example', display_name: 'Example' },
    plugin: { plugin_id: 'tools', display_name: 'Tools', version: '1.0.0' }, api: { major: 1 }, permissions: [],
    presentation: { locales: { default: 'en-US' } }, surfaces: [], workers: [], methods: [] },
};
const requirements: PluginPermissionRequirements = { plugin_instance_id: record.plugin_instance_id, plugin_version: record.version,
  active_fingerprint: record.active_fingerprint, management_revision: record.management_revision, required_permissions: [], contracts: [] };
beforeEach(() => {
  vi.resetAllMocks();
  api.identity.mockResolvedValue({ preview: { plugin_instance_id: record.plugin_instance_id } });
  api.client.mockReturnValue({ catalog: api.catalog, getPermissionRequirements: api.requirements });
  api.catalog.mockResolvedValue({ plugins: [structuredClone(record)] }); api.requirements.mockResolvedValue(structuredClone(requirements));
});
it.each(['none', 'connection', 'permission'] as const)('projects %s options from the exact author platform', async mode => {
  const installed = structuredClone(record);
  if (mode === 'connection') installed.manifest.network_access = { connectors: [{ connector_id: 'api', transport: 'http', scope: 'environment', configurable: true }] };
  api.catalog.mockResolvedValue({ plugins: [installed] });
  api.requirements.mockResolvedValue({ ...requirements, required_permissions: mode === 'permission' ? ['metrics.read'] : [] });
  const controller = new AbortController();
  await expect(loadAuthorSettingsAvailability('author-a', controller.signal)).resolves.toEqual({ pluginInstanceID: 'preview-a', hasOptions: mode !== 'none' });
  expect(api.identity).toHaveBeenCalledWith('author-a', controller.signal); expect(api.client).toHaveBeenCalledWith('author-a');
  expect(api.catalog).toHaveBeenCalledWith({ signal: controller.signal });
  expect(api.requirements).toHaveBeenCalledWith({ plugin_instance_id: 'preview-a' }, { signal: controller.signal });
});
it('does not open a platform when the draft has no preview', async () => {
  api.identity.mockResolvedValue({ preview: {} });
  await expect(loadAuthorSettingsAvailability('author-a', new AbortController().signal)).resolves.toBeNull();
  expect(api.client).not.toHaveBeenCalled();
});
it.each(['catalog', 'requirements', 'fingerprint', 'revision', 'version'])('rejects an inconsistent %s snapshot', async mismatch => {
  if (mismatch === 'catalog') api.catalog.mockResolvedValue({ plugins: [] });
  else api.requirements.mockResolvedValue({ ...requirements, ...({
    requirements: { plugin_instance_id: 'other-instance' }, fingerprint: { active_fingerprint: 'changed' },
    revision: { management_revision: 3 }, version: { plugin_version: '2.0.0' },
  }[mismatch]) });
  await expect(loadAuthorSettingsAvailability('author-a', new AbortController().signal)).rejects.toThrow('Preview settings identity changed');
});
it('does not turn failed reads into no-options metadata', async () => {
  api.requirements.mockRejectedValue(new Error('offline'));
  await expect(loadAuthorSettingsAvailability('author-a', new AbortController().signal)).rejects.toThrow('offline');
});
it('rejects canceled identity and catalog replies', async () => {
  const before = new AbortController(); before.abort();
  await expect(loadAuthorSettingsAvailability('author-a', before.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(api.client).not.toHaveBeenCalled();
  const during = new AbortController(); api.catalog.mockImplementation(async () => { during.abort(); return { plugins: [record] }; });
  await expect(loadAuthorSettingsAvailability('author-a', during.signal)).rejects.toMatchObject({ name: 'AbortError' });
});
