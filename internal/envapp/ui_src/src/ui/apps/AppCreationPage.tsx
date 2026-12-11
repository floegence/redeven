import { splitProps } from 'solid-js';
import { useI18n } from '../i18n';
import { CreationInstalledAccess } from './AppInstalledLaunchReview';
import { AppCreationWorkspace, type AppCreationWorkspaceProps } from './AppCreationWorkspace';
import type { AppInventoryProjection, AppLifecycleCommand, AppSurfaceLaunchTarget } from './appTypes';

export function AppCreationPage(props: Omit<AppCreationWorkspaceProps, 'onOpenInstalled' | 'onInstalled'> & {
  owner: object | false; project?: string | null;
  refresh: () => Promise<AppInventoryProjection | undefined>;
  reconcile: (id: string) => Promise<unknown> | undefined;
  launch: (target: AppSurfaceLaunchTarget, project: string) => Promise<void>;
  command: (command: AppLifecycleCommand, signal: AbortSignal) => Promise<void>;
  details: (id: string) => void;
}) {
  const i18n = useI18n();
  const [access, workspace] = splitProps(props, ['owner', 'project', 'refresh', 'reconcile', 'launch', 'command', 'details']);
  const refresh = async () => {
    const inventory = await access.refresh();
    if (!inventory) throw new Error(i18n.t('uiCopy.app.creation.inventoryFailed'));
    return inventory;
  };
  return <CreationInstalledAccess {...access} refresh={refresh} items={workspace.installedItems} canManage={!!workspace.canManage}>
    {open => <AppCreationWorkspace {...workspace} onInstalled={refresh} onOpenInstalled={open} />}
  </CreationInstalledAccess>;
}
