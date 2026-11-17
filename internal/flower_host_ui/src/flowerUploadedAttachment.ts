import type { FlowerAttachmentUploadInput, FlowerStagedAttachment } from '../../flower_ui/src/contracts/flowerSurfaceContracts';

function trim(value: unknown): string { return String(value ?? '').trim(); }

export function normalizeFlowerUploadedAttachment(response: Readonly<Record<string, unknown>>, input: Pick<FlowerAttachmentUploadInput, 'source' | 'capability_revision'>): FlowerStagedAttachment {
  const attachmentID = trim(response.attachment_id);
  const name = trim(response.display_name);
  const mimeType = trim(response.detected_media_type);
  const digest = trim(response.content_sha256).toLowerCase();
  const locator = trim(response.logical_locator);
  const sizeBytes = Number(response.size_bytes);
  if (!attachmentID || !name || !mimeType || !locator.startsWith('attachment://v1/') || !/^[0-9a-f]{64}$/u.test(digest) ||
      !Number.isSafeInteger(sizeBytes) || sizeBytes < 0) {
    throw new Error('Attachment upload returned invalid metadata.');
  }
  const codePoints = Number(response.unicode_code_points);
  const lines = Number(response.logical_line_count);
  return {
    attachment_id: attachmentID,
    name,
    mime_type: mimeType,
    size_bytes: sizeBytes,
    digest_sha256: digest,
    locator,
    source: input.source,
    ...(Number.isSafeInteger(codePoints) && codePoints >= 0 && Number.isSafeInteger(lines) && lines >= 0
      ? { text_stats: { code_points: codePoints, lines } }
      : {}),
    capability_revision: trim(response.capability_revision) || input.capability_revision,
    ...(Number.isSafeInteger(Number(response.created_at_unix_ms)) && Number(response.created_at_unix_ms) > 0
      ? { created_at_unix_ms: Math.floor(Number(response.created_at_unix_ms)) }
      : {}),
  };
}
