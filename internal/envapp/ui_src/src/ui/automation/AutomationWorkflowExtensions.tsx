import { FlowerExtensionsSurface } from '../../../../../flower_ui/src/extensions/FlowerExtensionsSurface';
import { flowerExtensionsAdapter } from '../../../../../flower_ui/host/extensionsAdapter';
import { extensionI18n } from '../../../../../flower_ui/src/extensions/context';
import { useI18n } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';

export default function AutomationWorkflowExtensions(props: { id: string; ready: boolean; admin: boolean; projectID?: string }) {
  const i18n = useI18n();
  // The keyed host captures one owner for every request, including late saves.
  const adapter = flowerExtensionsAdapter((method, path, body) => fetchSessionJSON(path, {
    method,
    ...(props.projectID ? { headers: { 'X-Redeven-Project-ID': props.projectID } } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }),
    { canInteract: () => props.ready, canAdmin: () => props.admin }, `/_redeven_proxy/api/automation/workflows/${encodeURIComponent(props.id)}/extensions`);
  return <FlowerExtensionsSurface presentation="dialog" adapter={{ ...adapter, managedSkillsOnly: true }} i18n={extensionI18n(i18n.locale())}/>;
}
