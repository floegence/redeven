import type { FilePreviewErrorType } from './filePreviewErrorUtils';
import type { BindPdfPreviewEditor } from './pdfPreviewEditor';
import { Show, createMemo } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import { Button } from '@floegence/floe-webapp-core/ui';
import { ConfirmDialog } from '../primitives/EnvAppModal';

import type { FilePreviewDescriptor, FilePreviewSurface } from '../utils/filePreview';
import { redevenSurfaceRoleClass } from '../utils/redevenSurfaceRoles';
import { FilePreviewContent } from './FilePreviewContent';
import { WindowModal } from './WindowModal';
import { useI18n } from '../i18n';

export interface FilePreviewPanelProps {
  controls?: import('../../../../../flower_ui/src/preview/PreviewReadControls').PreviewControls;
  location?: import('./FilePreviewContext').FilePreviewLocation;
  surface?: FilePreviewSurface;
  allowLocalWheel?: boolean;
  showHeader?: boolean;
  active?: boolean;
  contentRef?: (element: HTMLDivElement) => void;
  item?: FileItem | null;
  descriptor: FilePreviewDescriptor;
  text?: string;
  draftText?: string;
  editing?: boolean;
  bindPdfEditor?: BindPdfPreviewEditor;
  dirty?: boolean;
  saving?: boolean;
  saveError?: string | null;
  canEdit?: boolean;
  selectedText?: string;
  closeConfirmOpen?: boolean;
  closeConfirmMessage?: string;
  onCloseConfirmChange?: (open: boolean) => void;
  onConfirmDiscardClose?: () => void | Promise<void>;
  onStartEdit?: () => void;
  onDraftChange?: (value: string) => void;
  onSelectionChange?: (selectionText: string) => void;
  onSave?: () => void | Promise<void>;
  onDiscard?: () => void;
  message?: string;
  objectUrl?: string;
  resourceUrl?: string;
  bytes?: Uint8Array<ArrayBuffer> | null;
  truncated?: boolean;
  loading?: boolean;
  error?: string | null;
  errorType?: FilePreviewErrorType;
  onOpenParent?: () => void | Promise<void>;
  onRenderError?: (path: string, message?: string) => void;
  onResourceError?: (path:string,source:string) => void;
  onRetry?: () => void;
  onOpenSeparately?: () => void | Promise<void>;
  openSeparatelyLabel?: string;
  openingSeparately?: boolean;
  onCopyPath?: () => boolean | Promise<boolean>;
  onDownload?: () => void;
  onAskFlower?: (selectionText: string, anchor?: { x: number; y: number }) => void | Promise<void>;
  closeConfirmVariant?: 'dialog' | 'floating' | 'none';
  closeConfirmHost?: HTMLElement | null;
}

export function FilePreviewPanel(props: FilePreviewPanelProps) {
  const i18n = useI18n();
  const closeConfirmVariant = createMemo(() => props.closeConfirmVariant ?? 'none');

  const closeConfirmFooter = (
    <div class="border-t border-border/70 px-4 pt-3 pb-4">
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
        <Button size="sm" variant="outline" class="w-full sm:w-auto" onClick={() => props.onCloseConfirmChange?.(false)}>
          {i18n.t('common.actions.cancel')}
        </Button>
        <Button size="sm" variant="destructive" class="w-full sm:w-auto" disabled={props.saving} onClick={() => void props.onConfirmDiscardClose?.()}>
          {i18n.t('filePreview.discardChanges')}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <div class={cn('redeven-file-preview-panel', redevenSurfaceRoleClass('main'), 'flex h-full min-h-0 flex-col overflow-hidden')}>
        <div class="min-h-0 flex-1 overflow-hidden">
          <FilePreviewContent
            surface={props.surface}
            allowLocalWheel={props.allowLocalWheel}
            showHeader={props.showHeader}
            active={props.active}
            contentRef={props.contentRef}
            item={props.item}
            descriptor={props.descriptor}
            location={props.location}
            text={props.text}
            draftText={props.draftText}
            editing={props.editing}
            bindPdfEditor={props.bindPdfEditor}
            dirty={props.dirty}
            saving={props.saving}
            saveError={props.saveError}
            canEdit={props.canEdit}
            selectedText={props.selectedText}
            message={props.message}
            objectUrl={props.objectUrl}
            resourceUrl={props.resourceUrl}
            bytes={props.bytes}
            controls={props.controls}
            truncated={props.truncated}
            loading={props.loading}
            error={props.error}
            errorType={props.errorType}
            onOpenParent={props.onOpenParent}
            onResourceError={props.onResourceError}
            onRenderError={props.onRenderError}
            onRetry={props.onRetry}
            onOpenSeparately={props.onOpenSeparately}
            openSeparatelyLabel={props.openSeparatelyLabel}
            openingSeparately={props.openingSeparately}
            onCopyPath={props.onCopyPath}
            onStartEdit={props.onStartEdit}
            onDraftChange={props.onDraftChange}
            onSelectionChange={props.onSelectionChange}
            onSave={props.onSave}
            onDiscard={props.onDiscard}
            onDownload={props.onDownload}
            onAskFlower={props.onAskFlower}
          />
        </div>
      </div>

      <Show when={closeConfirmVariant() === 'dialog'}>
        <ConfirmDialog
          open={!!props.closeConfirmOpen}
          onOpenChange={(open) => props.onCloseConfirmChange?.(open)}
          title={i18n.t('filePreview.discardUnsavedTitle')}
          bodyDescription={props.closeConfirmMessage || i18n.t('filePreview.discardUnsavedDescription')}
          confirmText={i18n.t('filePreview.discardChanges')}
          variant="destructive"
          onConfirm={() => void props.onConfirmDiscardClose?.()}
        />
      </Show>

      <Show when={closeConfirmVariant() === 'floating'}>
        <WindowModal
          open={!!props.closeConfirmOpen}
          host={props.closeConfirmHost ?? null}
          title={i18n.t('filePreview.discardUnsavedTitle')}
          bodyDescription={props.closeConfirmMessage || i18n.t('filePreview.discardUnsavedDescription')}
          footer={closeConfirmFooter}
          class="w-[min(30rem,calc(100%-1rem))]"
          onOpenChange={(open) => props.onCloseConfirmChange?.(open)}
        />
      </Show>
    </>
  );
}
