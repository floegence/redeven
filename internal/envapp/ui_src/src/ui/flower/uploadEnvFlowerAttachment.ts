import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { normalizeFlowerUploadedAttachment } from '../../../../../flower_host_ui/src/flowerUploadedAttachment';
import type { FlowerAttachmentUploadInput, FlowerStagedAttachment } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { LocalStagedAttachmentResponse } from '../services/localApi';

export async function uploadEnvFlowerAttachment(input: FlowerAttachmentUploadInput, send: (path: string, init: RequestInit) => Promise<LocalStagedAttachmentResponse>): Promise<FlowerStagedAttachment> {
  if (input.signal.aborted) {
    const error = new Error('Attachment upload was cancelled.');
    error.name = 'AbortError';
    throw error;
  }
  const canonicalName = input.file.name.normalize('NFC');
  const contentSHA256 = bytesToHex(sha256(new Uint8Array(await input.file.arrayBuffer())));
  const displayNameSHA256 = bytesToHex(sha256(new TextEncoder().encode(canonicalName)));
  const file = new File([input.file], canonicalName, { type: input.file.type });
  const form = new FormData();
  form.append('source', input.source === 'long_text' ? 'long_text' : 'uploaded_file');
  form.append('file', file, file.name);
  input.on_progress({ attempt_id: input.attempt_id, loaded: 0, indeterminate: true });
  const response = await send('/_redeven_proxy/api/ai/uploads', {
    method: 'POST', body: form, signal: input.signal,
    headers: {
      'Idempotency-Key': input.request_id,
      'Upload-Staging-Scope-ID': input.staging_scope.staging_scope_id,
      'Upload-Staging-Capability': input.staging_scope.capability,
      'Upload-Content-SHA256': contentSHA256,
      'Upload-Content-Length': String(file.size),
      'Upload-Display-Name-SHA256': displayNameSHA256,
    },
  });
  input.on_progress({ attempt_id: input.attempt_id, loaded: file.size, total: file.size, indeterminate: false });
  return normalizeFlowerUploadedAttachment(response, input);
}
