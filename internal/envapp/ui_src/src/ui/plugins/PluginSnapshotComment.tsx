import { Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from 'solid-js';
import { ImageAnnotationSurface, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import { Camera, MessageSquare, ZoomIn, ZoomOut, Eye, EyeOff, Hand, Maximize2 } from 'lucide-solid';
import { Button, Dialog, PromptCard } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import type { PluginCommentSnapshot } from './pluginCommentSnapshot';

export function PluginSnapshotComment(props: {
  owner?: HTMLElement;
  anchor?: { x: number; y: number };
  draft: PluginCommentSnapshot;
  capturing: boolean;
  preparing: boolean;
  sending: boolean;
  sendable: boolean;
  error: string;
  annotated?: File;
  onText: (text: string) => void;
  onAnnotation: (annotation: ImageAnnotation) => void;
  onCapture: () => void;
  onUpload: (file: File) => void;
  onClose: () => void;
  onSubmit: () => void;
}): JSX.Element {
  const i18n = useI18n();
  const [url, setURL] = createSignal('');
  const [annotatedURL, setAnnotatedURL] = createSignal('');
  const [inspecting, setInspecting] = createSignal(false);
  const [zoom, setZoom] = createSignal(1);
  const [showAnnotation, setShowAnnotation] = createSignal(true);
  const [panning, setPanning] = createSignal(false);
  let editor: HTMLTextAreaElement | undefined;
  const originalFile = createMemo(() => props.draft.capture?.original);
  createEffect(() => {
    const original = originalFile();
    if (!original) { setURL(''); return; }
    const objectURL = URL.createObjectURL(original); setURL(objectURL); setZoom(1); setPanning(false);
    onCleanup(() => URL.revokeObjectURL(objectURL));
  });
  createEffect(() => {
    const file = props.annotated;
    if (!file) { setAnnotatedURL(''); return; }
    const objectURL = URL.createObjectURL(file); setAnnotatedURL(objectURL);
    onCleanup(() => URL.revokeObjectURL(objectURL));
  });
  const locked = () => props.capturing || props.sending;
  const attachmentURL = createMemo(() => annotatedURL() || (props.draft.capture?.annotation ? '' : url()));
  const annotationDisabled = createMemo(() => locked() || !showAnnotation());
  const annotationPanning = createMemo(() => panning() && zoom() > 1);
  const coordinateLabel = () => {
    const capture = props.draft.capture, value = capture?.annotation;
    if (!value) return '';
    if (value.kind === 'rectangle' && value.x === 0 && value.y === 0 && value.width === capture!.width && value.height === capture!.height) return i18n.t('uiCopy.plugin.creation.wholePreview');
    return `① ${Math.round(value.x)}, ${Math.round(value.y)}${value.kind === 'rectangle' ? ` · ${Math.round(value.width)} × ${Math.round(value.height)}` : ''}`;
  };
  return <>
    <PromptCard open owner={props.owner} anchor={props.anchor} zIndex={ENV_APP_FLOATING_LAYER.windowBase} class="plugin-snapshot-comment"
      title={i18n.t('uiCopy.plugin.creation.comment')} icon={<MessageSquare size={15} />} closeLabel={i18n.t('uiCopy.plugin.creation.commentClose')}
      value={props.draft.text} onValueChange={text => props.onText(text.slice(0, 4000))} inputLabel={i18n.t('uiCopy.plugin.creation.commentPlaceholder')}
      placeholder={i18n.t('uiCopy.plugin.creation.commentPlaceholder')} editorRef={element => { editor = element; }}
      submitLabel={i18n.t('uiCopy.plugin.creation.sendComment')} onSubmit={props.onSubmit} onClose={() => { if (!inspecting()) props.onClose(); }}
      busy={props.sending} submitDisabled={!props.sendable}
      containsTarget={target => target instanceof Element && Boolean(target.closest('.plugin-comment-detail'))}
      attachment={{ label: i18n.t('uiCopy.plugin.creation.uploadScreenshot'), accept: 'image/png', onFiles: files => { if (!locked() && files[0]) props.onUpload(files[0]); } }}
      tools={<Button size="sm" variant="ghost" icon={Camera} aria-label={i18n.t('uiCopy.plugin.creation.retakeScreenshot')} disabled={locked()} onClick={props.onCapture} />}
      references={<button type="button" class="plugin-comment-attachment" disabled={!attachmentURL() || props.preparing || locked()}
        aria-label={i18n.t('uiCopy.plugin.creation.inspectScreenshot')} onClick={() => setInspecting(true)}>
        <span class="plugin-comment-attachment-image">
          <Show when={attachmentURL()} fallback={<Camera size={24} />}><img src={attachmentURL()} alt={i18n.t('uiCopy.plugin.creation.sentScreenshot')} /></Show>
          <Show when={attachmentURL()}><Maximize2 size={14} class="plugin-comment-attachment-expand" /></Show>
        </span>
        <span class="plugin-comment-attachment-description">
          <strong>{i18n.t(props.capturing || props.preparing ? 'uiCopy.plugin.creation.preparingScreenshot' : 'uiCopy.plugin.creation.screenshotAttachment')}</strong>
          <span class="plugin-snapshot-coordinate">{coordinateLabel()}</span>
          <Show when={props.draft.capture?.version}><span>{props.draft.capture!.version}</span></Show>
        </span>
      </button>}
      feedback={<Show when={props.error}><p class="plugin-snapshot-error" role="alert">{props.error}</p></Show>}
    />
    <Dialog open={inspecting()} onOpenChange={open => { setInspecting(open); if (!open) editor?.focus({ preventScroll: true }); }}
      title={i18n.t('uiCopy.plugin.creation.screenshotAttachment')} closeLabel={i18n.t('uiCopy.plugin.creation.commentClose')}
      class="plugin-comment-detail" contentClass="plugin-comment-detail-content" globalZIndex={ENV_APP_FLOATING_LAYER.productModal} escapeKeyPhase="bubble">
      <div class="plugin-snapshot-toolbar">
        <span class="plugin-snapshot-coordinate">{coordinateLabel()}</span>
        <div>
          <Button size="sm" variant="ghost" icon={ZoomOut} aria-label={i18n.t('uiCopy.plugin.creation.zoomOut')} disabled={zoom() <= 1} onClick={() => setZoom(value => Math.max(1, value - .5))} />
          <Button size="sm" variant="ghost" icon={ZoomIn} aria-label={i18n.t('uiCopy.plugin.creation.zoomIn')} disabled={zoom() >= 4} onClick={() => setZoom(value => Math.min(4, value + .5))} />
          <Button size="sm" variant="ghost" icon={Hand} aria-label={i18n.t('uiCopy.plugin.creation.panImage')} aria-pressed={panning()} disabled={zoom() <= 1} onClick={() => setPanning(value => !value)} />
          <Button size="sm" variant="ghost" icon={showAnnotation() ? Eye : EyeOff} aria-label={i18n.t('uiCopy.plugin.creation.toggleAnnotation')} aria-pressed={showAnnotation()} onClick={() => setShowAnnotation(value => !value)} />
        </div>
      </div>
      <div class="plugin-snapshot-image">
        <Show when={props.draft.capture && url()}>
          <ImageAnnotationSurface src={url()} width={props.draft.capture!.width} height={props.draft.capture!.height} label={i18n.t('uiCopy.plugin.creation.frozenFrame')}
            annotation={props.draft.capture!.annotation} onChange={props.onAnnotation} disabled={annotationDisabled()} panning={annotationPanning()} zoom={zoom()} showAnnotation={showAnnotation()} />
        </Show>
      </div>
      <p class="plugin-comment-detail-hint">{i18n.t('uiCopy.plugin.creation.annotationHint')}</p>
    </Dialog>
  </>;
}
