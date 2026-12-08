import type { FlowerAttachmentItem } from './createFlowerAttachmentController';

export function createSubmittedImages() {
  const images = new Map<string, File>();
  let bytes = 0;
  const key = (request: string, upload: string) => JSON.stringify([request, upload]);
  const remove = (id: string) => {
    bytes -= images.get(id)?.size ?? 0;
    images.delete(id);
  };
  return {
    remember(request: string, upload: string, file: File) {
      const id = key(request, upload);
      remove(id);
      images.set(id, file);
      bytes += file.size;
      while (images.size > 64 || bytes > 64 * 1024 * 1024) remove(images.keys().next().value!);
    },
    capture(request: string, items: readonly FlowerAttachmentItem[], files: readonly { local_id: string; file: File }[]) {
      for (const item of items) {
        const file = files.find(source => source.local_id === item.local_id)?.file;
        if (!item.staged || !file || !item.mime_type.startsWith('image/')) continue;
        this.remember(request, item.staged.attachment_id, file);
      }
    },
    get(request: string, upload: string) { return images.get(key(request, upload)); },
    release(request: string, upload: string) { remove(key(request, upload)); },
  };
}

export function previewUploadID(source: string) {
  if (source.startsWith('staged:')) return source.slice(7);
  return /^\/_redeven_proxy\/api\/ai\/uploads\/(upl_[\w-]+)\?/u.exec(source)?.[1] ?? '';
}
