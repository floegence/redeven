import { authorPreviewIdentity, createAuthorPlatformClient } from './pluginAuthorApi';
import { projectPluginInventory } from './pluginInventoryProjection';
import type { PluginInventoryItem } from './pluginTypes';

export type AuthorSettingsAvailability = Readonly<{ pluginInstanceID: string; hasOptions: boolean }>;

export function hasAuthorSettingsOptions(item: PluginInventoryItem): boolean {
  return Boolean(item.networkConnectors?.length || item.authorization?.permissions.length);
}

// IMPORTANT: Discovery is read-only and exact-instance-bound. An unavailable
// catalog/permission read is not an empty configuration. Never resume/apply a
// workspace or borrow an installed plugin's settings to populate this list.
export async function loadAuthorSettingsAvailability(workspaceID: string, signal: AbortSignal): Promise<AuthorSettingsAvailability | null> {
  const identity = await authorPreviewIdentity(workspaceID, signal);
  signal.throwIfAborted();
  const instance = identity.preview.plugin_instance_id;
  if (!instance) return null;
  const client = createAuthorPlatformClient(workspaceID);
  const [catalog, requirements] = await Promise.all([
    client.catalog({ signal }),
    client.getPermissionRequirements({ plugin_instance_id: instance }, { signal }),
  ]);
  signal.throwIfAborted();
  const record = catalog.plugins.find(plugin => plugin.plugin_instance_id === instance);
  if (!record || requirements.plugin_instance_id !== instance || requirements.active_fingerprint !== record.active_fingerprint
    || requirements.management_revision !== record.management_revision || requirements.plugin_version !== record.version) throw new Error('Preview settings identity changed');
  const item = projectPluginInventory({ officialCatalog: [], installedPlugins: [record], permissionRequirements: [requirements] }).items[0];
  return { pluginInstanceID: instance, hasOptions: hasAuthorSettingsOptions(item) };
}
