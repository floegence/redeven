import { isRichFilePreview } from '../../../../../flower_ui/src/preview/previewKinds';
import type { FilePreviewDescriptor, PreviewMode } from '../utils/filePreview';
import { DOCUMENT_BYTES, TEXT_PAGE_BYTES } from '../../../../../flower_ui/src/preview/filePreviewPolicy';

export const REDEVEN_FILE_PREVIEW_LIMITS = {
  defaultMaxBytes: DOCUMENT_BYTES,
  textMaxBytes: TEXT_PAGE_BYTES,
  sniffBytes: 64 * 1024,
} as const;

export type RedevenFilePreviewReadPlan = Readonly<{
  strategy: 'bytes' | 'resource';
  maxBytes: number;
  readBytes: number;
  rejectOversizedBeforeRead: boolean;
  oversizedMessage: string;
}>;

export function getRedevenFilePreviewOversizedMessage(mode: PreviewMode): string {
  switch (mode) {
    case 'image':
      return 'This image is too large to preview.';
    case 'pdf':
      return 'This PDF is too large to preview.';
    case 'pptx':
      return 'This presentation is too large to preview.';
    case 'docx':
      return 'This document is too large to preview.';
    case 'xlsx':
      return 'This spreadsheet is too large to preview.';
    case 'video':
      return 'This video is too large to preview.';
    case 'audio':
      return 'This audio file is too large to preview.';
    default:
      return 'This file is too large to preview.';
  }
}

export function getRedevenFilePreviewReadPlan(descriptor: FilePreviewDescriptor, name = ''): RedevenFilePreviewReadPlan {
  if (descriptor.mode === 'video' || descriptor.mode === 'audio') {
    return {
      strategy: 'resource',
      maxBytes: Number.POSITIVE_INFINITY,
      readBytes: 0,
      rejectOversizedBeforeRead: false,
      oversizedMessage: getRedevenFilePreviewOversizedMessage(descriptor.mode),
    };
  }

  if (descriptor.mode === 'text' && !isRichFilePreview(name)) {
    return {
      strategy: 'bytes',
      maxBytes: REDEVEN_FILE_PREVIEW_LIMITS.textMaxBytes,
      readBytes: REDEVEN_FILE_PREVIEW_LIMITS.textMaxBytes,
      rejectOversizedBeforeRead: false,
      oversizedMessage: getRedevenFilePreviewOversizedMessage(descriptor.mode),
    };
  }

  if (descriptor.mode === 'binary') {
    return {
      strategy: 'bytes',
      maxBytes: REDEVEN_FILE_PREVIEW_LIMITS.defaultMaxBytes,
      readBytes: REDEVEN_FILE_PREVIEW_LIMITS.sniffBytes,
      rejectOversizedBeforeRead: true,
      oversizedMessage: getRedevenFilePreviewOversizedMessage('binary'),
    };
  }

  return {
    strategy: 'bytes',
    maxBytes: REDEVEN_FILE_PREVIEW_LIMITS.defaultMaxBytes,
    readBytes: REDEVEN_FILE_PREVIEW_LIMITS.defaultMaxBytes,
    rejectOversizedBeforeRead: descriptor.mode !== 'unsupported',
    oversizedMessage: getRedevenFilePreviewOversizedMessage(descriptor.mode),
  };
}
