import type { FileItem } from '@floegence/floe-webapp-core/file-browser';

import type { FlowerLinkedContextPathOpenRequest, FlowerSurfaceAdapter } from '../../../../../flower_ui/src';
import type { FilePreviewOpenOptions } from '../widgets/FilePreviewContext';
import { basenameFromAbsolutePath, dirnameAbsolute, normalizeAbsolutePath } from '../utils/askFlowerPath';
import { fileItemFromPath } from '../utils/filePreviewItem';
import { selectFileLinkTarget, type FilePreviewLocation } from '../../../../../flower_ui/src/preview/fileLinkTarget';

type LinkedContextNavigationOptions = Readonly<{
  openFilePreview: (item: FileItem, options?: FilePreviewOpenOptions) => Promise<void>;
  checkFileReadable?: (path: string, signal: AbortSignal) => Promise<void>;
  openFileBrowserAtPath: (
    path: string,
    options?: Readonly<{
      title?: string;
      openStrategy?: 'focus_latest_or_create' | 'create_new';
    }>,
  ) => Promise<void>;
  notifyInvalidFilePath: () => void;
  notifyInvalidDirectoryPath: () => void;
}>;

export type FlowerCanonicalReferenceNavigationTarget = Readonly<{
  kind: 'file' | 'directory';
  label: string;
  path: string;
}>;

export function createFlowerLinkedContextNavigation(options: LinkedContextNavigationOptions): Readonly<{
  openMessageFile: NonNullable<FlowerSurfaceAdapter['openMessageFile']>;
  openCanonicalReferenceTarget: (target: FlowerCanonicalReferenceNavigationTarget) => Promise<void>;
  openLinkedFilePreview: (request: FlowerLinkedContextPathOpenRequest) => Promise<void>;
  openLinkedDirectoryBrowser: (request: FlowerLinkedContextPathOpenRequest) => Promise<void>;
}> {
  const openFilePath = async (rawPath: string, signal = new AbortController().signal, location?: FilePreviewLocation, checked = false): Promise<void> => {
    const path = normalizeAbsolutePath(rawPath);
    if (!path) {
      options.notifyInvalidFilePath();
      return;
    }
    signal.throwIfAborted();
    if (!checked) await options.checkFileReadable?.(path, signal);
    signal.throwIfAborted();
    await options.openFilePreview(fileItemFromPath(path), {
      focus: true,
      ...(location && { location }),
      reusePolicy: 'same_file_or_create',
    });
  };
  const openDirectoryPath = async (rawPath: string, title?: string): Promise<void> => {
    const path = normalizeAbsolutePath(rawPath);
    if (!path) {
      options.notifyInvalidDirectoryPath();
      return;
    }
    await options.openFileBrowserAtPath(path, {
      title: String(title ?? '').trim() || basenameFromAbsolutePath(path),
      openStrategy: 'focus_latest_or_create',
    });
  };

  return {
    openMessageFile: async ({ action, kind, signal = new AbortController().signal, ...target }) => {
      signal.throwIfAborted();
      const { path, location } = target.literalPath && options.checkFileReadable ? await selectFileLinkTarget(target, path => options.checkFileReadable!(path, signal)) : target;
      signal.throwIfAborted();
      if (action === 'preview') await openFilePath(path, signal, location, path === target.literalPath);
      else await openDirectoryPath(kind === 'directory' ? path : dirnameAbsolute(path));
    },
    openCanonicalReferenceTarget: async (target) => {
      if (target.kind === 'file') {
        await openFilePath(target.path);
        return;
      }
      await openDirectoryPath(target.path, target.label);
    },
    openLinkedFilePreview: async (request) => openFilePath(request.path),
    openLinkedDirectoryBrowser: async (request) => openDirectoryPath(request.path),
  };
}
