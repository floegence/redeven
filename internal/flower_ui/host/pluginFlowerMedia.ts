import { isHTMLFile } from '../src/preview/filePreviewPolicy';
import { readPreviewChunks } from '../src/preview/readPreviewChunks';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { FlowerAttachmentStagingScope, FlowerSurfaceAdapter } from '../src/contracts/flowerSurfaceContracts';
import { normalizeFlowerAttachmentCapability } from '../src/attachments/flowerAttachmentModel';
import { normalizeFlowerAttachmentStagingScope } from '../../flower_host_ui/src/flowerAttachmentStaging';
import { normalizeFlowerUploadedAttachment } from '../../flower_host_ui/src/flowerUploadedAttachment';
import { readFlowerFileChunks, type FlowerFileChunk } from '../../flower_host_ui/src/flowerFileChunks';
import { messageAttachmentPath } from './messageAttachmentPath';
import { toolImagePath } from './toolImagePath';
import type { PluginFlowerTransport } from './pluginFlowerSurfaceAdapter';

type MediaAdapter = Pick<FlowerSurfaceAdapter,
  'loadAttachmentCapability' | 'createAttachmentStagingScope' | 'bindAttachmentStagingScope' |
  'releaseAttachmentStagingScope' | 'uploadAttachment' | 'deleteStagedAttachment' |
  'readStagedLongText' | 'loadStagedAttachmentPreview' | 'loadToolImage' | 'loadMessageAttachment' | 'loadMessageFile' | 'loadTaskFile' | 'loadComputerFrame' | 'setComputerViewer' | 'inputComputerControl'>;

const maxUploadBytes = 10 << 20;
const scopeInput = (scope: FlowerAttachmentStagingScope) => ({ staging_scope_id: scope.staging_scope_id, capability: scope.capability });
function encodeBytes(bytes: Uint8Array): string {
  let text = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(text);
}

/** Reads only the closed, binding-authorized file catalog. Canonical display
 * URLs are parsed as identities and are never fetched as ambient host routes. */
export function createPluginFlowerMedia(bridge: PluginFlowerTransport, lifetime: AbortSignal): MediaAdapter {
  const request = <T,>(effect: 'read' | 'write' | 'delete', operation: string, input: unknown, signal?: AbortSignal) =>
    bridge.request<T>(effect, operation, input, signal ? AbortSignal.any([signal, lifetime]) : lifetime);
  const thread = <T,>(effect: 'read' | 'write', operation: string, id: string, input: unknown, signal?: AbortSignal) =>
    request<T>(effect, operation, { thread_id: id, input }, signal);
  const blob = async (read: (offset: number) => Promise<FlowerFileChunk>, signal: AbortSignal, maxBytes = 20 << 20): Promise<Blob> => {
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let mediaType = '';
    for await (const part of readFlowerFileChunks(async offset => {
      const chunk = await read(offset);
      if (offset === 0) mediaType = chunk.media_type ?? 'application/octet-stream';
      else if ((chunk.media_type ?? 'application/octet-stream') !== mediaType) throw new Error('File media type changed during preview.');
      return chunk;
    }, signal)) {
      if (part.size > maxBytes) throw new Error('File exceeds the preview size limit.');
      parts.push(part.bytes);
    }
    signal.throwIfAborted();
    return new Blob(parts, { type: mediaType });
  };
  const preview: NonNullable<FlowerSurfaceAdapter['loadStagedAttachmentPreview']> = async (attachment, scope, signal) => {
    const result = await blob(offset => request('read', 'staging.read', { ...scopeInput(scope), attachment_id: attachment.attachment_id, offset }, signal), signal ? AbortSignal.any([signal, lifetime]) : lifetime, maxUploadBytes);
    const bytes = new Uint8Array(await result.arrayBuffer());
    if (result.size !== attachment.size_bytes || bytesToHex(sha256(bytes)) !== attachment.digest_sha256) throw new Error('Attachment preview failed integrity validation.');
    return result;
  };
  return {
    loadMessageFile: ({path, signal, ...options}) => readPreviewChunks(
      offset => request('read', 'workspace.file.read', {path, offset}, signal), AbortSignal.any([lifetime, signal]),
      options, path, isHTMLFile(path) ? 'text/plain' : undefined,
    ),
    loadComputerFrame: async input => {
      const result = await blob(offset => thread('read', 'computer.frame', input.thread_id, { target_id: input.target_id, offset,
        ...(input.private_frame ? { private: { ...input.private_frame, thread_id: input.thread_id } } : { resource_ref: input.resource_ref }) }, input.signal), input.signal);
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(result.type)) throw new Error('Computer frame media type is invalid.');
      if (!input.private_frame && bytesToHex(sha256(new Uint8Array(await result.arrayBuffer()))) !== input.sha256) throw new Error('Computer frame failed integrity validation.');
      return result;
    },
    setComputerViewer: async input => { await request('read', 'computer.viewer', input); },
    inputComputerControl: async input => { await bridge.request('execute', 'computer.input', input, lifetime); },
    loadAttachmentCapability: async modelID => {
      const result = normalizeFlowerAttachmentCapability(await request('read', 'attachment.capability', { model_id: modelID }));
      if (result.model_id !== modelID || result.max_file_size_bytes > maxUploadBytes) throw new Error('Invalid Flower attachment capability.');
      return result;
    },
    createAttachmentStagingScope: async (targetID, target) => {
      if (!targetID) throw new Error('Attachment staging requires a stable target identity.');
      const threadID = targetID;
      if (target?.kind === 'draft') {
        const result = await request<FlowerAttachmentStagingScope>('write', 'staging.draft', { key: targetID });
        return normalizeFlowerAttachmentStagingScope(result, result.capability, result.target_id);
      }
      const result = await thread<FlowerAttachmentStagingScope>('write', 'staging.create', threadID, {});
      return normalizeFlowerAttachmentStagingScope(result, result.capability, threadID);
    },
    bindAttachmentStagingScope: async (scope, threadID) => {
      const result = await thread<FlowerAttachmentStagingScope>('write', 'staging.bind', threadID, { ...scopeInput(scope), expected_target_id: scope.target_id });
      return normalizeFlowerAttachmentStagingScope(result, result.capability, threadID);
    },
    releaseAttachmentStagingScope: async scope => { await request('delete', 'staging.release', scopeInput(scope)); },
    uploadAttachment: async input => {
      input.signal.throwIfAborted();
      if (input.file.size > maxUploadBytes) throw new Error('Attachment exceeds the upload size limit.');
      const name = input.file.name.normalize('NFC');
      const bytes = new Uint8Array(await input.file.arrayBuffer());
      type Progress = { id: string; offset: number; complete: boolean };
      const progress = await request<Progress>('write', 'upload.begin', {
        ...scopeInput(input.staging_scope), request_id: input.request_id, name,
        media_type: input.file.type, source: input.source === 'long_text' ? 'long_text' : 'uploaded_file',
        sha256: bytesToHex(sha256(bytes)), name_sha256: bytesToHex(sha256(new TextEncoder().encode(name))), size: bytes.length,
      }, input.signal);
      const report = (offset: number) => input.on_progress({ attempt_id: input.attempt_id, loaded: offset, total: bytes.length, indeterminate: false });
      if (!progress.id || !Number.isSafeInteger(progress.offset) || progress.offset < 0 || progress.offset > bytes.length) throw new Error('Invalid upload acknowledgement.');
      // A completed transport has released its buffer; finish reopens the same
      // canonical receipt. Interrupted transfers resume at the verified offset.
      let offset = progress.complete ? bytes.length : progress.offset;
      report(offset);
      while (offset < bytes.length) {
        const next = Math.min(offset + (256 << 10), bytes.length);
        const ack = await request<Progress>('write', 'upload.chunk', { id: progress.id, offset, bytes: encodeBytes(bytes.subarray(offset, next)) }, input.signal);
        if (ack.id !== progress.id || ack.offset !== next || ack.complete) throw new Error('Invalid upload chunk acknowledgement.');
        offset = next;
        report(offset);
      }
      const uploaded = await request<Record<string, unknown>>('write', 'upload.finish', { id: progress.id }, input.signal);
      return normalizeFlowerUploadedAttachment(uploaded, input);
    },
    deleteStagedAttachment: async (id, scope) => { await request('delete', 'staging.delete', { ...scopeInput(scope), attachment_id: id }); },
    loadStagedAttachmentPreview: preview,
    readStagedLongText: async (attachment, scope) => {
      if (attachment.source !== 'long_text') throw new Error('Attachment is not editable long text.');
      const content = await preview(attachment, scope, lifetime);
      return { attachment, text: new TextDecoder('utf-8', { fatal: true }).decode(await content.arrayBuffer()) };
    },
    loadToolImage: async input => {
      toolImagePath(input);
      const result = await blob(offset => thread('read', 'image.read', input.thread_id, { resource_ref: input.resource_ref, item_id: input.item_id, offset }, input.signal), AbortSignal.any([lifetime, input.signal]), 10 << 20);
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(result.type)) throw new Error('Invalid tool image.');
      return result;
    },
    loadMessageAttachment: async ({ url, signal }) => {
      const parsed = new URL(messageAttachmentPath(url), 'https://flower.invalid');
      const media = /^\/_redeven_proxy\/api\/ai\/threads\/([A-Za-z0-9_-]+)\/tool-media\/locator\/([a-f0-9]{64})$/u.exec(parsed.pathname);
      if (media) return blob(offset => thread('read', 'image.read', media[1]!, { resource_ref: `media:v1:${media[2]}`, offset }, signal), AbortSignal.any([lifetime, signal]), 10 << 20);
      return blob(offset => thread('read', 'attachment.read', parsed.searchParams.get('thread_id')!, {
        attachment_id: parsed.pathname.split('/').at(-1), offset,
        ...(parsed.searchParams.has('turn_id') ? { turn_id: parsed.searchParams.get('turn_id') } : { queue_id: parsed.searchParams.get('queue_id') }),
      }, signal), AbortSignal.any([lifetime, signal]), maxUploadBytes);
    },
    loadTaskFile: (id, path, working, signal, options) => readPreviewChunks(offset => thread('read', 'files.read', id, { path, working, offset }, signal), AbortSignal.any([lifetime, signal]), options ?? {}, path),
  };
}
