import "./styles/task-file-preview.css";
import type { DiagramLabels } from '@floegence/floe-webapp-core/diagrams';
import { lazy, Suspense, Show, type Component } from 'solid-js';
import { SandboxedHtmlFrame } from '@floegence/floe-webapp-core/html-preview';
import { FlowerMarkdownBlock } from './chat/markdown/FlowerMarkdownBlock';
import { Button, Dialog } from '@floegence/floe-webapp-core/ui';
import { ArrowLeft, Download } from '@floegence/floe-webapp-core/icons';
import type { FlowerAttachmentPreviewSource } from './attachments/FlowerAttachmentPreviewWindow';
import { LoadedFilePreview } from './preview/LoadedFilePreview';
import { isHTMLFile } from './preview/filePreviewPolicy';
import { isRichFilePreview } from './preview/previewKinds';
const FlowerRichFilePreview = lazy(() => import('./preview/FlowerRichFilePreview').then(module => ({ default: module.FlowerRichFilePreview })));
import type { TaskFilesCopy } from './taskFilesCopy';

export type FlowerTaskFilePreviewContentProps = { name: string; path?: string; mime: string; blob: Blob; active?: boolean; location?: FlowerAttachmentPreviewSource['location'] };
export type FlowerTaskFilePreviewSource = FlowerAttachmentPreviewSource & { path?: string; download?: () => void };

/** The child Dialog inherits the host layer and owns focus/Escape above the retained list. */
export function FlowerTaskFilePreview(props: {
  source: FlowerTaskFilePreviewSource; copy: TaskFilesCopy; diagramLabels?: DiagramLabels; onClose: () => void; downloading: boolean; actionError?: string;
  renderContent?: Component<FlowerTaskFilePreviewContentProps>;
}) {
  return <Dialog open onOpenChange={open => { if (!open) props.onClose(); }} title={props.source.name}
    closeLabel={props.copy.close} class="flower-task-file-preview-dialog w-[min(64rem,96vw)] max-w-none"
    contentClass="flower-task-file-preview-content"
    footer={<><Show when={props.actionError}><p class="flower-task-files-notice text-destructive" role="alert">{props.actionError}</p></Show><div class="flower-task-file-preview-footer">
      <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={props.onClose}>{props.copy.back}</Button>
      <Show when={props.source.download}><Button variant="ghost" size="sm" icon={Download} loading={props.downloading}
        onClick={() => props.source.download?.()}>{props.copy.download}</Button></Show>
    </div></>}>
    <LoadedFilePreview location={props.source.location} source={props.source} copy={props.copy} custom={!!props.renderContent} unavailable={props.copy.previewFailed}>
      {({blob, text, url, mime}) =>
        <Show when={props.renderContent} fallback={
          <Show when={isRichFilePreview(props.source.name)} fallback={<Show when={mime.startsWith('image/')} fallback={
            <Show when={mime === 'application/pdf'} fallback={
              <Show when={mime.startsWith('text/') || isHTMLFile(props.source.name, mime)} fallback={<div class="flower-task-preview-state">{props.copy.unsupported}</div>}>
                <Show when={isHTMLFile(props.source.name, mime)} fallback={
                  <Show when={mime.split(';')[0] === 'text/markdown'} fallback={<pre class="flower-attachment-preview-text">{text}</pre>}>
                    <div class="flower-task-preview-markdown" data-floe-scroll-viewport><FlowerMarkdownBlock diagramLabels={props.diagramLabels} content={text} copyCodeLabel={props.copy.copyCode} codeCopiedLabel={props.copy.copied} /></div>
                  </Show>
                }><SandboxedHtmlFrame class="flower-task-preview-html" html={text} title={props.source.name}
                  renderPending={() => <span class="flower-task-preview-state" role="status">{props.copy.loading}</span>}
                  labels={{ pointerLocked: props.copy.pointerLocked, linkUnavailable: props.copy.unavailable, anchorUnavailable: props.copy.unavailable }} /></Show>
              </Show>
            }><object class="flower-attachment-preview-document" data={url} type="application/pdf">{props.copy.unsupported}</object></Show>
          }><img class="flower-attachment-preview-image" src={url} alt={props.source.name} /></Show>}><Suspense fallback={<div class="flower-task-preview-state">{props.copy.loading}</div>}><FlowerRichFilePreview name={props.source.name} path={props.source.path} mime={mime} blob={blob} copy={props.copy} /></Suspense></Show>
        }>{Content => { const Renderer = Content(); return <Renderer name={props.source.name} path={props.source.path} location={props.source.location} mime={mime} blob={blob} />; }}</Show>
      }
    </LoadedFilePreview>
  </Dialog>;
}
