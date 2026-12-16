import type { PluginBridgeClient, PluginSurfaceFileExportMediaType } from '@floegence/redevplugin-ui/plugin';
import type { FlowerSurfaceAdapter } from '../src/contracts/flowerSurfaceContracts';

// Unsupported preview MIME types still export unchanged bytes as a binary file.
const mediaTypes: ReadonlySet<string> = new Set<PluginSurfaceFileExportMediaType>([
  'image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'text/plain', 'application/pdf', 'application/zip',
  'application/octet-stream', 'application/json', 'text/markdown', 'text/csv', 'text/html',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

/** Exports are an explicit user action through the platform's trusted host
 * destination picker. The sandbox never navigates to an ambient host file URL. */
export function createPluginFlowerExports(adapter: FlowerSurfaceAdapter, bridge: Pick<PluginBridgeClient, 'exportFile'>, signal: AbortSignal): FlowerSurfaceAdapter {
  const active = new Map<string, number>();
  const exportFile = async (file: Blob, name: string) => {
    signal.throwIfAborted();
    if (file.size > 16 << 20) throw new Error('File exceeds the 16 MiB export limit.');
    const mime = file.type.split(';', 1)[0]!.toLowerCase();
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal.throwIfAborted();
    await bridge.exportFile({ fileName: name, mediaType: (mediaTypes.has(mime) ? mime : 'application/octet-stream') as PluginSurfaceFileExportMediaType, bytes }, { signal });
  };
  const download = async (threadID: string, read: () => Promise<Blob>, name: string) => {
    active.set(threadID, (active.get(threadID) ?? 0) + 1);
    try { await exportFile(await read(), name); }
    finally { const remaining = (active.get(threadID) ?? 1) - 1; if (remaining) active.set(threadID, remaining); else active.delete(threadID); }
  };
  return Object.assign(Object.create(adapter) as FlowerSurfaceAdapter, { exportFile,
    hasActiveTaskFileDownloads: id => (active.get(id) ?? 0) > 0,
    downloadTaskFile: (id, path, working) => download(id, async () => {
      const file = await adapter.loadTaskFile!(id, path, working, signal, {complete: true});
      if (file.textPage) throw new Error('Cannot export a partial preview.');
      return file;
    }, path.split(/[\\/]/u).at(-1) || 'file'),
    downloadTaskMaterial: (id, item) => download(id, () => adapter.loadMessageAttachment!({ url: item.url, signal }), item.name),
  } satisfies Partial<FlowerSurfaceAdapter>);
}
