import { FlowerMessageImage } from '../chat/FlowerMessageImage';
import { FileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import type { Component } from 'solid-js';
import { IslandBadgeActionGlyph, IslandGlyph } from '../icons/IslandGlyph';
import { createEffect, createSignal, Index, onCleanup, Show } from 'solid-js';
import { FolderOpen, Refresh, X } from '@floegence/floe-webapp-core/icons';

import type { FlowerAttachmentItem } from './createFlowerAttachmentController';
import { isFlowerImageMimeType } from './flowerAttachmentPresentation';

export type FlowerAttachmentLaneCopy = Readonly<{
  listLabel: string;
  retry: string;
  reselect: string;
  cancel: string;
  remove: string;
  restore: string;
  preview: string;
  copyReference: string;
  uploading: string;
  queued: string;
  preparingUpload: string;
  uploadPaused: string;
  ready: string;
  failed: string;
  incompatible: string;
  reselectRequired: string;
  errorTooLarge: string;
  errorCountExceeded: string;
  errorTotalSizeExceeded: string;
  errorUnsupported: string;
  errorInvalidEncoding: string;
  errorUploadFailed: string;
  errorUnavailable: string;
  lines: (count: number) => string;
  added: (name: string) => string;
  converted: (name: string) => string;
  uploaded: (name: string) => string;
  uploadFailedAnnouncement: (name: string) => string;
}>;

export type FlowerAttachmentLaneProps = Readonly<{
  items: readonly FlowerAttachmentItem[];
  copy: FlowerAttachmentLaneCopy;
  locale?: string;
  island?: boolean;
  disabled?: boolean;
  onRetry: (localID: string) => void;
  onReselect: (localID: string) => void;
  onCancel: (localID: string) => void;
  onRemove: (localID: string) => void;
  onRestore: (localID: string) => void;
  onPreview?: (item: FlowerAttachmentItem) => void;
  loadAdmittedPreview?: (url: string, signal: AbortSignal) => Promise<Blob>;
  onFocusFallback?: () => void;
}>;

function formatIECBytes(bytes: number, locale?: string): string {
  const normalized = Math.max(0, Number(bytes) || 0);
  const units = ['B', 'KiB', 'MiB', 'GiB'] as const;
  let value = normalized;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const formatter = new Intl.NumberFormat(locale, {
    maximumFractionDigits: unit === 0 ? 0 : value < 10 ? 1 : 0,
  });
  return `${formatter.format(value)} ${units[unit]}`;
}

function itemStatus(item: FlowerAttachmentItem, copy: FlowerAttachmentLaneCopy): string {
  switch (item.status) {
    case 'local_validating': return copy.preparingUpload;
    case 'queued': return item.wait_reason === 'paused' ? copy.uploadPaused
      : item.wait_reason === 'capability' || item.wait_reason === 'staging' ? copy.preparingUpload : copy.queued;
    case 'uploading': return copy.uploading;
    case 'staged_ready': return copy.ready;
    case 'reselect_required': return copy.reselectRequired;
    case 'validation_error':
    case 'upload_error': return copy.failed;
  }
}

function itemError(item: FlowerAttachmentItem, copy: FlowerAttachmentLaneCopy): string {
  switch (item.error_code) {
    case 'attachment_too_large': return copy.errorTooLarge;
    case 'attachment_count_exceeded': return copy.errorCountExceeded;
    case 'attachment_total_size_exceeded': return copy.errorTotalSizeExceeded;
    case 'attachment_unsupported': return copy.errorUnsupported;
    case 'attachment_invalid_text_encoding': return copy.errorInvalidEncoding;
    case 'attachment_upload_failed': return copy.errorUploadFailed;
    case 'attachment_unavailable': return copy.errorUnavailable;
    case 'attachment_restore_failed': return copy.errorUploadFailed;
    default: return '';
  }
}

export const FlowerAttachmentLane: Component<FlowerAttachmentLaneProps> = (props) => {
  const itemButtons = new Map<string, HTMLButtonElement>();
  const [failedPreviews, setFailedPreviews] = createSignal<ReadonlySet<string>>(new Set());
  const [announcement, setAnnouncement] = createSignal<Readonly<{ id: number; text: string }> | null>(null);
  let announcementID = 0;
  let previousItems = new Map<string, FlowerAttachmentItem>();
  createEffect(() => {
    const messages: string[] = [];
    const currentItems = new Map<string, FlowerAttachmentItem>();
    for (const item of props.items) {
      const previousItem = previousItems.get(item.local_id);
      const previous = previousItem?.status;
      currentItems.set(item.local_id, item);
      if (previous !== item.status || previousItem?.wait_reason !== item.wait_reason) {
        console.debug('Flower attachment state changed.', { local_id: item.local_id, status: item.status, wait_reason: item.wait_reason });
      }
      if (!previous && (item.status === 'upload_error' || item.status === 'validation_error')) {
        messages.push(props.copy.uploadFailedAnnouncement(item.name));
      } else if (!previous) {
        messages.push(item.source === 'long_text' ? props.copy.converted(item.name) : props.copy.added(item.name));
      } else if (previous !== item.status && item.status === 'staged_ready') {
        messages.push(props.copy.uploaded(item.name));
      } else if (previous !== item.status && (item.status === 'upload_error' || item.status === 'validation_error')) {
        messages.push(props.copy.uploadFailedAnnouncement(item.name));
      }
    }
    previousItems = currentItems;
    if (messages.length > 0) setAnnouncement({ id: ++announcementID, text: messages.join(' ') });
  });
  const removeWithFocus = (localID: string) => {
    const index = props.items.findIndex((item) => item.local_id === localID);
    const item = props.items[index];
    const nextID = props.items[index + 1]?.local_id ?? props.items[index - 1]?.local_id;
    if (item?.status === 'uploading' || item?.status === 'queued') props.onCancel(localID);
    else props.onRemove(localID);
    queueMicrotask(() => {
      if (nextID) itemButtons.get(nextID)?.focus();
      else props.onFocusFallback?.();
    });
  };

  return (
    <div class="flower-attachment-lane" role="list" aria-label={props.copy.listLabel}>
      <Show when={announcement()} keyed>
        {(message) => (
          <span
            class="flower-visually-hidden"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-announcement-id={message.id}
          >
            {message.text}
          </span>
        )}
      </Show>
      <Index each={props.items}>
        {(item) => {
          let removeButton: HTMLButtonElement | undefined;
          createEffect(() => {
            const localID = item().local_id;
            if (!removeButton) return;
            const button = removeButton;
            itemButtons.set(localID, button);
            onCleanup(() => {
              if (itemButtons.get(localID) === button) itemButtons.delete(localID);
            });
          });
          const status = () => itemStatus(item(), props.copy);
          const error = () => itemError(item(), props.copy);
          const errorDescriptionID = () => `flower-attachment-error-${item().local_id}`;
          const image = () => isFlowerImageMimeType(item().mime_type);
          const previewKey = () => `${item().local_id}:${item().preview_url ?? ''}`;
          const previewable = () => Boolean(props.onPreview && (item().staged || item().admitted?.url || item().preview_url));
          const attachmentFeedback = () => (
            <span class="flower-attachment-feedback" title={error() || status()}>
              <Show when={item().status === 'uploading'}>
                <Show
                  when={!item().progress_indeterminate && item().total_bytes !== undefined}
                  fallback={<span class="flower-attachment-progress-indeterminate">{props.copy.uploading}</span>}
                >
                  <progress
                    class="flower-attachment-progress"
                    max={item().total_bytes}
                    value={item().loaded_bytes}
                    aria-label={`${item().name}: ${props.copy.uploading}`}
                  />
                </Show>
              </Show>
              <Show when={item().error_code} fallback={
                <Show when={item().status !== 'uploading'}><span>{status()}</span></Show>
              }>
                <span id={errorDescriptionID()} class="flower-attachment-error">{error()}</span>
              </Show>
            </span>
          );
          const fileIcon = () => props.island ? <IslandGlyph kind="file" name={item().name}/> : <FileItemIcon size={18} item={{ name: item().name, type: 'file' }} />;
          const attachmentSummary = () => (
            <>
              <Show when={image()} fallback={<span class="flower-attachment-file-icon" aria-hidden="true">{fileIcon()}</span>}>
                <span class="flower-attachment-image-thumb" aria-hidden="true">
                  <Show when={item().admitted?.url && props.loadAdmittedPreview} fallback={<Show
                    when={!failedPreviews().has(previewKey()) && item().preview_url}
                    fallback={<span class="flower-attachment-image-placeholder">{fileIcon()}</span>}
                  >
                    {(url) => (
                      <img
                        src={url()}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={() => setFailedPreviews((current) => {
                          if (current.has(previewKey())) return current;
                          const next = new Set(current);
                          next.add(previewKey());
                          return next;
                        })}
                      />
                    )}
                  </Show>}>
                    <FlowerMessageImage src={item().admitted!.url!} alt="" name={item().name} unavailableLabel={props.copy.failed}
                      thumbnail load={props.loadAdmittedPreview!} onOpen={() => props.onPreview?.(item())} />
                  </Show>
                </span>
              </Show>
              <Show when={!image()}>
                <span class="flower-attachment-body">
                  <span class="flower-attachment-name" title={item().name}>{item().name}</span>
                  <Show when={item().status !== 'staged_ready'}>{attachmentFeedback()}</Show>
                </span>
              </Show>
            </>
          );
          return (
            <div
              class="flower-attachment-item"
              role="listitem"
              data-attachment-kind={image() ? 'image' : 'file'}
              data-attachment-source={item().source}
              data-attachment-status={item().status}
              data-attachment-wait-reason={item().wait_reason}
              aria-label={[
                item().name,
                formatIECBytes(item().size_bytes, props.locale),
                item().text_stats ? props.copy.lines(item().text_stats!.lines) : '',
                item().mime_type,
                status(),
              ].filter(Boolean).join(', ')}
              aria-describedby={item().error_code ? errorDescriptionID() : undefined}
            >
              <Show
                when={previewable()}
                fallback={<div class="flower-attachment-preview-trigger" data-disabled="true">{attachmentSummary()}</div>}
              >
                <button
                  type="button"
                  class="flower-attachment-preview-trigger"
                  aria-label={`${props.copy.preview}: ${item().name}`}
                  title={`${props.copy.preview}: ${item().name}`}
                  disabled={props.disabled}
                  onClick={() => props.onPreview?.(item())}
                >
                  {attachmentSummary()}
                </button>
              </Show>
              <Show when={image() && item().status !== 'staged_ready'}>
                {attachmentFeedback()}
              </Show>
              <span class="flower-attachment-actions">
                <Show when={item().source === 'long_text'}>
                  <button
                    type="button"
                    class="flower-attachment-icon-button"
                    aria-label={props.copy.restore}
                    title={props.copy.restore}
                    disabled={props.disabled}
                    onClick={() => props.onRestore(item().local_id)}
                  >
                    {props.island ? <IslandBadgeActionGlyph action="restore"/> : <Refresh aria-hidden="true" />}
                  </button>
                </Show>
                <Show when={item().status === 'upload_error'}>
                  <button
                    type="button"
                    class="flower-attachment-icon-button"
                    aria-label={props.copy.retry}
                    title={props.copy.retry}
                    disabled={props.disabled}
                    onClick={() => props.onRetry(item().local_id)}
                  >{props.island ? <IslandBadgeActionGlyph action="retry"/> : <Refresh />}</button>
                </Show>
                <Show when={item().status === 'reselect_required'}>
                  <button
                    type="button"
                    class="flower-attachment-icon-button"
                    aria-label={props.copy.reselect}
                    title={props.copy.reselect}
                    disabled={props.disabled}
                    onClick={() => props.onReselect(item().local_id)}
                  >
                    {props.island ? <IslandBadgeActionGlyph action="reselect"/> : <FolderOpen aria-hidden="true" />}
                  </button>
                </Show>
                <button
                  ref={(node) => { removeButton = node; }}
                  type="button"
                  class="flower-attachment-icon-button flower-attachment-remove"
                  aria-label={props.copy.remove}
                  title={props.copy.remove}
                  disabled={props.disabled}
                  onClick={() => removeWithFocus(item().local_id)}
                >{props.island ? <IslandBadgeActionGlyph action="remove"/> : <X aria-hidden="true" />}</button>
              </span>
            </div>
          );
        }}
      </Index>
    </div>
  );
};
