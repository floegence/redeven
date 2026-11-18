import { splitProps } from 'solid-js';
import { useI18n } from '../i18n';
import { CreationInstalledAccess } from './PluginInstalledLaunchReview';
import { PluginCreationWorkspace, type PluginCreationWorkspaceProps } from './PluginCreationWorkspace';
import type { PluginInventoryProjection, PluginLifecycleCommand, PluginSurfaceLaunchTarget } from './pluginTypes';

export function PluginCreationPage(props: Omit<PluginCreationWorkspaceProps, 'onOpenInstalled' | 'onInstalled'> & {
  owner: object | false; project?: string | null;
  refresh: () => Promise<PluginInventoryProjection | undefined>;
  reconcile: (id: string) => Promise<unknown> | undefined;
  launch: (target: PluginSurfaceLaunchTarget, project: string) => Promise<void>;
  command: (command: PluginLifecycleCommand, signal: AbortSignal) => Promise<void>;
  details: (id: string) => void;
}) {
  const i18n = useI18n();
  const [access, workspace] = splitProps(props, ['owner', 'project', 'refresh', 'reconcile', 'launch', 'command', 'details']);
  const refresh = async () => {
    const inventory = await access.refresh();
    if (!inventory) throw new Error(i18n.t('uiCopy.plugin.creation.inventoryFailed'));
    return inventory;
  };
  return <CreationInstalledAccess {...access} refresh={refresh} items={workspace.installedItems} canManage={!!workspace.canManage}>
    {open => <PluginCreationWorkspace {...workspace} onInstalled={refresh} onOpenInstalled={open} />}
  </CreationInstalledAccess>;
}
