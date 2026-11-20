import { createMemo } from 'solid-js';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { flowerExtensionsAdapter } from '../../../../../flower_ui/host/extensionsAdapter';
import { extensionI18n } from '../../../../../flower_ui/src/extensions/context';
import { FlowerExtensionsSurface } from '../../../../../flower_ui/src/extensions/FlowerExtensionsSurface';
import '../../../../../flower_ui/src/extensions/extensions.css';

/** This editor is rendered in the authenticated parent. Credentials and all
 * management requests stay outside the plugin bridge and model context. */
export default function PluginFlowerConnectionManager(props: { knownIDs: string[]; canManage: () => boolean; onAdded: (id: string) => void; onClose: () => void }) {
  const i18n = useI18n();
  const known = new Set(props.knownIDs);
  const adapter = flowerExtensionsAdapter((method, path, body) => fetchSessionJSON(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { canInteract: props.canManage, canAdmin: props.canManage });
  const context = createMemo(() => ({ ...adapter, i18n: extensionI18n(i18n.locale()),
    listMCP: async () => { const catalog = await adapter.listMCP(); for (const server of catalog.servers) if (!known.has(server.id)) { known.add(server.id); props.onAdded(server.id); } return catalog; },
    saveMCP: async (input: Parameters<typeof adapter.saveMCP>[0]) => { const catalog = await adapter.saveMCP(input); for (const server of catalog.servers) if (!known.has(server.id)) { known.add(server.id); props.onAdded(server.id); } return catalog; },
  }));
  return <Dialog open onOpenChange={open => { if (!open) props.onClose(); }} title={i18n.t('uiCopy.pluginFlower.manageConnections')} class="w-[min(52rem,calc(100%-1rem))] bg-background" footer={<button class="rounded-md border px-4 py-2" onClick={props.onClose}>{i18n.t('uiCopy.pluginFlower.backToSelection')}</button>}>
    <FlowerExtensionsSurface presentation="embedded" initialSection="mcp" adapter={context()} i18n={extensionI18n(i18n.locale())} />
  </Dialog>;
}
