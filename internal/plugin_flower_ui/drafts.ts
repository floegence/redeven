import { bytesToHex } from '@noble/hashes/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { createFlowerComposerDraftCoordinator, type FlowerComposerDraftSnapshot, type FlowerComposerDraftValue } from '../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import type { PluginFlowerTransport } from '../flower_ui/host/pluginFlowerSurfaceAdapter';

type FileDescriptor = { local_id: string; file_id: string; name: string; type: string; size: number; digest: string };
type SavedValue = { version: 1; draft: FlowerComposerDraftValue; files: FileDescriptor[] };
type SavedDraft = { scope_id: string; thread_id: string; revision: number; value: SavedValue };
type FileChunk = { scope_id: string; file_id: string; digest: string; size: number; offset: number; bytes: string };
const encode = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};

export async function createPluginFlowerDrafts(transport: PluginFlowerTransport, signal: AbortSignal, onError: (error: unknown) => void) {
  const saved = await transport.request<SavedDraft[]>('read', 'drafts.list', {}, signal);
  const revisions = new Map(saved.map(draft => [draft.scope_id, draft.revision]));
  const pending = new Map<string, FlowerComposerDraftSnapshot>();
  const retainedFiles = new WeakMap<File, FileDescriptor>();
  let ready = false;
  let running = false;
  let failed = false;
  const waiters = new Set<() => void>();
  const coordinator = createFlowerComposerDraftCoordinator({ onChange: snapshot => {
    if (!ready || signal.aborted) return;
    pending.set(snapshot.scope_id, snapshot);
    void persist();
  } });
  const readFile = async (scope: string, descriptor: FileDescriptor) => {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let offset = 0;
    do {
      const chunk = await transport.request<FileChunk>('read', 'draft.file.read', { scope_id: scope, file_id: descriptor.file_id, offset }, signal);
      if (chunk.scope_id !== scope || chunk.file_id !== descriptor.file_id || chunk.digest !== descriptor.digest || chunk.offset !== offset || chunk.size !== descriptor.size) throw new Error('Saved attachment identity changed.');
      const bytes = Uint8Array.from(atob(chunk.bytes), char => char.charCodeAt(0));
      if (bytes.length > (256 << 10) || offset + bytes.length > descriptor.size || bytes.length === 0 && offset < descriptor.size) throw new Error('Saved attachment is incomplete.');
      chunks.push(bytes); offset += bytes.length;
    } while (offset < descriptor.size);
    const file = new File(chunks, descriptor.name, { type: descriptor.type });
    if (bytesToHex(sha256(new Uint8Array(await file.arrayBuffer()))) !== descriptor.digest) throw new Error('Saved attachment failed integrity validation.');
    retainedFiles.set(file, descriptor);
    return { local_id: descriptor.local_id, file };
  };
  for (const item of saved) {
    if (Object.keys(item.value).length === 0) continue;
    if (item.value?.version !== 1 || !item.value.draft || typeof item.value.draft.text !== 'string' || !Array.isArray(item.value.files) || !Array.isArray(item.value.draft.attachments) || !Array.isArray(item.value.draft.references)) throw new Error('Unsupported saved Flower draft.');
    const files: { local_id: string; file: File }[] = [];
    for (const descriptor of item.value.files) {
      try { files.push(await readFile(item.scope_id, descriptor)); }
      catch (error) { if (signal.aborted) throw error; onError(error); }
    }
    coordinator.restoreDraft({ scope_id: item.scope_id, value: { ...item.value.draft, attachments: item.value.draft.attachments.map(attachment => ({ ...attachment,
      attempt_state: attachment.admitted ? 'staged_ready' : files.some(file => file.local_id === attachment.local_id) ? 'queued' : 'reselect_required',
    })) }, files });
  }
  ready = true;
  async function persist() {
    if (running || failed || signal.aborted) return;
    running = true;
    try {
      while (pending.size && !signal.aborted) {
        const [scope, snapshot] = pending.entries().next().value!;
        pending.delete(scope);
        const restart = coordinator.snapshotForRestart(scope, false);
        const descriptors: FileDescriptor[] = [];
        for (const entry of restart.files) {
          let descriptor = retainedFiles.get(entry.file);
          if (!descriptor) {
            const bytes = new Uint8Array(await entry.file.arrayBuffer());
            descriptor = { local_id: entry.local_id, file_id: entry.local_id, name: entry.file.name, type: entry.file.type, size: entry.file.size, digest: bytesToHex(sha256(bytes)) };
          }
          descriptors.push({ ...descriptor, local_id: entry.local_id });
        }
        const intent = restart.value;
        const hasContent = intent.text || intent.attachments.length || intent.references.length || intent.goal_edit || intent.goal_command || intent.input_drafts || intent.model_id_override || intent.permission_type_override || intent.working_dir_override || intent.reasoning_selection;
        const value = hasContent ? { version: 1, draft: intent, files: descriptors } : {};
        const result = await transport.request<SavedDraft>('write', 'draft.save', { scope_id: scope,
          thread_id: scope.startsWith('thread-') ? scope : scope.startsWith('message-edit:') ? scope.split(':')[1] : '', revision: revisions.get(scope) ?? 0, value }, signal);
        if (result.scope_id !== scope || result.revision !== (revisions.get(scope) ?? 0) + 1) throw new Error('Flower draft acknowledgement changed.');
        revisions.set(scope, result.revision);
        for (const [index, entry] of restart.files.entries()) {
          const descriptor = descriptors[index]!;
          const bytes = new Uint8Array(await entry.file.arrayBuffer());
          let offset = 0;
          do {
            const part = bytes.subarray(offset, offset + (256 << 10));
            const result = await transport.request<{ offset: number }>('write', 'draft.file.write', { scope_id: scope, file_id: descriptor.file_id, digest: descriptor.digest, size: bytes.length, offset, bytes: encode(part) }, signal);
            if (result.offset < offset + part.length || result.offset > bytes.length) throw new Error('Saved attachment acknowledgement changed.');
            offset = result.offset;
          } while (offset < bytes.length);
          retainedFiles.set(entry.file, descriptor);
        }
        await transport.request('delete', 'draft.files.prune', { scope_id: scope, keep: descriptors.map(file => file.file_id) }, signal);
        if (coordinator.read(scope).revision > snapshot.revision && !pending.has(scope)) pending.set(scope, coordinator.read(scope));
      }
    } catch (error) {
      // A conflict or lost acknowledgement must never overwrite a newer view.
      failed = true;
      if (!signal.aborted) onError(error);
    } finally { running = false; for (const done of waiters) done(); waiters.clear(); }
  }
  return { coordinator, flush: async () => {
    await persist();
    if (running) await new Promise<void>(resolve => waiters.add(resolve));
    return !failed && pending.size === 0 && !signal.aborted;
  } };
}
