import { PagedTextPreview, PreviewLoading, previewSize, type PreviewControls } from '../../../../../flower_ui/src/preview/PreviewReadControls';
import { taskFilesEnUS, type TaskFilesCopy } from '../../../../../flower_ui/src/taskFilesCopy';
import { Button } from '@floegence/floe-webapp-core/ui';
import { FilePreviewSearchScope, registerFilePreviewSearch } from './FilePreviewSearch';
import { handlePreviewSearchShortcut } from './previewSearchShortcut';
import type { FilePreviewErrorType } from './filePreviewErrorUtils';
import type { BindPdfPreviewEditor } from './pdfPreviewEditor';
import { Match, Switch, Show, Suspense, createMemo, lazy } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import type { FileItem } from '@floegence/floe-webapp-core/file-browser';
import { renderRedevenFilePreviewBody } from '../file-preview/rendererRegistry';
import { RedevenLoadingCurtain } from '../primitives/RedevenLoadingCurtain';
import type { FilePreviewDescriptor, FilePreviewSurface } from '../utils/filePreview';
import { REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS } from '../workbench/surface/workbenchTextSelectionSurface';
import { FilePreviewErrorState } from './FilePreviewErrorState';
import { classifyFilePreviewError } from './filePreviewErrorUtils';
import { useI18n } from '../i18n';
import { FilePreviewActions } from './FilePreviewActions';
const ThemeImportAction = lazy(() => import('../file-preview/ThemeImportAction'));

export interface FilePreviewContentProps {
  controls?: PreviewControls;
  location?: import('./FilePreviewContext').FilePreviewLocation;
  /** Surface ownership for the preview shell. Window is reserved for desktop floating hosts. */
  surface?: FilePreviewSurface;
  /** Workbench passes the selected widget's ownership; ordinary windows allow local input. */
  allowLocalWheel?: boolean;
  item?: FileItem | null;
  descriptor: FilePreviewDescriptor;
  showHeader?: boolean;
  active?: boolean;
  text?: string;
  draftText?: string;
  editing?: boolean;
  bindPdfEditor?: BindPdfPreviewEditor;
  dirty?: boolean;
  saving?: boolean;
  saveError?: string | null;
  canEdit?: boolean;
  selectedText?: string;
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
  onOpenSeparately?: () => void | Promise<void>;
  openSeparatelyLabel?: string;
  openingSeparately?: boolean;
  onCopyPath?: () => boolean | Promise<boolean>;
  contentRef?: (element: HTMLDivElement) => void;
  onStartEdit?: () => void;
  onDraftChange?: (value: string) => void;
  onSelectionChange?: (selectionText: string) => void;
  onSave?: () => void;
  onDiscard?: () => void;
  onDownload?: () => void;
  onAskFlower?: (selectionText: string, anchor?: { x: number; y: number }) => void | Promise<void>;
  onRetry?: () => void;
}

export function FilePreviewContent(props: FilePreviewContentProps) {
  const i18n = useI18n();
  const copy = createMemo(() => Object.fromEntries(Object.keys(taskFilesEnUS).map(key => [key, i18n.t(('flowerSurface.taskFiles.' + key) as Parameters<typeof i18n.t>[0])])) as TaskFilesCopy);
  const resolvedError = () => props.error;
  const resolvedPath = () => String(props.item?.path ?? '').trim();
  const showHeader = () => props.showHeader !== false;
  const openParent = () => resolvedPath() && resolvedPath() !== '/' ? props.onOpenParent : undefined;
  const ownsViewport = createMemo(() => ['pdf', 'docx', 'pptx', 'xlsx', 'image', 'video', 'audio', 'text', 'markdown', 'html'].includes(props.descriptor.mode));
  let previewContentEl: HTMLDivElement | undefined;

  return (
    <FilePreviewSearchScope inherit enabled={showHeader()}>
    <div onKeyDown={event => { if (props.active !== false) handlePreviewSearchShortcut(event); }} class="redeven-file-preview flex h-full min-h-0 flex-col overflow-hidden">
      <Show when={showHeader()}>
        <div class={cn('redeven-file-preview-toolbar flex shrink-0 items-center gap-2 border-b border-border px-2.5 py-2 sm:px-3', props.surface === 'window' && 'redeven-file-preview-toolbar-window')}>
          <div class="flex min-w-0 flex-1 items-center gap-2">
            <span class="hidden shrink-0 text-[11px] uppercase tracking-[0.08em] text-muted-foreground sm:inline">{i18n.t('filePreview.pathLabel')}</span>
            <span
              class="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
              title={resolvedPath() || i18n.t('filePreview.unknownPath')}
            >
              {resolvedPath() || i18n.t('filePreview.unknownPath')}
            </span>
          </div>
          <FilePreviewActions {...props} contentElement={previewContentEl} />
        </div>
      </Show>

      <Show when={(props.item?.name.endsWith('.floe-theme.json') || props.item?.name.endsWith('.terminal-theme.json')) && !props.editing && !props.loading && !props.error && !props.truncated && props.text} keyed>{text =>
        <Suspense><ThemeImportAction text={text} terminal={props.item?.name.endsWith('.terminal-theme.json')} active={props.active !== false} /></Suspense>
      }</Show>
      <div
        ref={(element) => {
          previewContentEl = element;
          props.contentRef?.(element);
        }}
        {...REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS}
        class={cn('redeven-file-preview-canvas relative flex-1 min-h-0 min-w-0', ownsViewport() ? 'overflow-hidden' : 'overflow-auto')}
      >
        <Switch fallback={<Show when={!resolvedError()}>{renderRedevenFilePreviewBody(props)}</Show>}>
          <Match when={props.loading && props.controls && !resolvedError()}>
            <div class={props.descriptor.mode === 'html' ? 'redeven-html-preview-pending' : 'h-full'}>
              <PreviewLoading copy={copy()} progress={props.controls?.progress} cancel={() => props.controls?.cancel()} />
            </div>
          </Match>
          <Match when={props.controls?.canceled}>
            <div class="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
              {copy().previewCanceled}<Button size="sm" variant="outline" onClick={props.onRetry}>{copy().retry}</Button>
            </div>
          </Match>
          <Match when={props.controls?.tooLarge}>
            <div class="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm" role="alert">
              <strong>{i18n.t('filePreview.errorFileTooLargeTitle')}</strong>
              <span class="text-xs text-muted-foreground">{previewSize(props.controls!.tooLarge!)} · {copy().previewLimit}</span>
              <div class="flex flex-wrap justify-center gap-1">
                <Show when={props.onDownload}><Button size="sm" variant="primary" onClick={props.onDownload}>{copy().download}</Button></Show>
                <Show when={props.onOpenParent}><Button size="sm" variant="ghost" onClick={props.onOpenParent}>{copy().folder}</Button></Show>
              </div>
            </div>
          </Match>
          <Match when={!resolvedError() && props.controls?.page} keyed>{page =>
            <PagedTextPreview location={props.location} page={page} text={props.text ?? ''} copy={copy()} active={props.active} registerSearch={registerFilePreviewSearch} seek={offset => props.controls?.seek(offset)} />
          }</Match>
        </Switch>

        <Show when={resolvedError()}>
          <FilePreviewErrorState
            errorType={props.errorType ?? classifyFilePreviewError(resolvedError())}
            message={resolvedError()}
            onRetry={props.onRetry}
            path={resolvedPath()}
            busy={props.loading}
            onOpenParent={openParent()}
            onCopyPath={props.onCopyPath}
          />
        </Show>

        <RedevenLoadingCurtain
          visible={!props.controls && !!props.loading && !resolvedError() && props.descriptor.mode !== 'html'}
          eyebrow={i18n.t('filePreview.previewEyebrow')}
          message={props.message || i18n.t('filePreview.loadingFile')}
        />
      </div>
    </div>
    </FilePreviewSearchScope>
  );
}
