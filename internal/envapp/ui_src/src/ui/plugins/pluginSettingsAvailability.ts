import { authorPreviewIdentity, createAuthorPlatformClient } from './pluginAuthorApi';
import { projectPluginInventory } from './pluginInventoryProjection';
import type { PluginInventoryItem } from './pluginTypes';

export type AuthorSettingsAvailability = Readonly<{ pluginInstanceID: string; hasOptions: boolean }>;

export function hasAuthorSettingsOptions(item: PluginInventoryItem): boolean {
  return Boolean(item.networkConnectors?.length);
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
  const catalog = await client.catalog({ signal });
  signal.throwIfAborted();
  const record = catalog.plugins.find(plugin => plugin.plugin_instance_id === instance);
  if (!record) throw new Error('Preview settings identity changed');
  const item = projectPluginInventory({ officialCatalog: [], installedPlugins: [record] }).items[0];
  return { pluginInstanceID: instance, hasOptions: hasAuthorSettingsOptions(item) };
}
