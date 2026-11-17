import { For, Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from 'solid-js';
import { ImageAnnotationSurface, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import { Camera, MessageSquare, ZoomIn, ZoomOut, Eye, EyeOff, Hand, Maximize2, Plus, Trash2 } from 'lucide-solid';
import { Button, Dialog, PromptCard } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { PLUGIN_COMMENT_LIMIT, type PluginCommentSnapshot } from './pluginCommentSnapshot';
import { PluginCommentActions } from './PluginCommentToolbar';

export function PluginSnapshotComment(props: {
  owner?: HTMLElement;
  anchor?: { x: number; y: number };
  draft: PluginCommentSnapshot;
  activeIndex: number;
  onSelect: (index: number) => void;
  onAdd: (annotation: ImageAnnotation) => void;
  onRemove: (index: number) => void;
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
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDiscard: () => void;
}): JSX.Element {
  const i18n = useI18n();
  const [url, setURL] = createSignal('');
  const [annotatedURL, setAnnotatedURL] = createSignal('');
  const [adding, setAdding] = createSignal(false);
  const active = () => props.draft.comments[props.activeIndex] ?? props.draft.comments[0]!;
  const annotations = () => props.draft.comments.flatMap(comment => comment.annotation ? [comment.annotation] : []);
  let detailEditor: HTMLTextAreaElement | undefined;
  const [inspecting, setInspecting] = createSignal(false);
  const [zoom, setZoom] = createSignal(1);
  const [showAnnotation, setShowAnnotation] = createSignal(true);
  const [panning, setPanning] = createSignal(false);
  let editor: HTMLTextAreaElement | undefined;
  const activeID = createMemo(() => active().id);
  createEffect(() => {
    const id = activeID(), detail = inspecting();
    queueMicrotask(() => {
      if (activeID() === id && !props.sending) (detail ? detailEditor : editor)?.focus({ preventScroll: true });
    });
  });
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
  const attachmentURL = createMemo(() => annotatedURL() || url());
  const annotationDisabled = createMemo(() => locked() || !showAnnotation());
  const annotationPanning = createMemo(() => panning() && zoom() > 1);
  const submitLabel = createMemo(() => props.draft.comments.length > 1
    ? i18n.t('uiCopy.plugin.creation.sendComments', { count: props.draft.comments.length })
    : i18n.t('uiCopy.plugin.creation.sendComment'));
  const attachment = createMemo(() => props.draft.comments.length === 1 ? {
    label: i18n.t('uiCopy.plugin.creation.uploadScreenshot'), accept: 'image/png',
    onFiles: (files: File[]) => { if (!locked() && files[0]) props.onUpload(files[0]); },
  } : undefined);
  const coordinateLabel = () => {
    const capture = props.draft.capture, value = active().annotation;
    if (!value) return '';
    if (value.kind === 'rectangle' && value.x === 0 && value.y === 0 && value.width === capture!.width && value.height === capture!.height) return i18n.t('uiCopy.plugin.creation.wholePreview');
    return `${props.activeIndex + 1} · ${Math.round(value.x)}, ${Math.round(value.y)}${value.kind === 'rectangle' ? ` · ${Math.round(value.width)} × ${Math.round(value.height)}` : ''}`;
  };
  return <>
    <PromptCard open owner={props.owner} anchor={props.anchor} zIndex={ENV_APP_FLOATING_LAYER.windowBase} class="plugin-snapshot-comment"
      title={i18n.t('uiCopy.plugin.creation.comment')} icon={<MessageSquare size={15} />} closeLabel={i18n.t('uiCopy.plugin.creation.commentClose')}
      value={active().text} onValueChange={text => props.onText(text.slice(0, 4000))} inputLabel={i18n.t('uiCopy.plugin.creation.commentPlaceholder')}
      placeholder={i18n.t('uiCopy.plugin.creation.commentPlaceholder')} editorRef={element => { editor = element; }}
      submitLabel={submitLabel()} onSubmit={props.onSubmit} onClose={() => { if (!inspecting()) props.onClose(); }}
      busy={props.sending} submitDisabled={!props.sendable}
      containsTarget={target => target instanceof Element && Boolean(target.closest('.plugin-comment-detail, .plugin-comment-frozen-canvas, .plugin-comment-toolbar'))}
      attachment={attachment()}
      tools={<>
        <Show when={props.draft.comments.length === 1}><Button size="sm" variant="ghost" icon={Camera} aria-label={i18n.t('uiCopy.plugin.creation.retakeScreenshot')} disabled={locked()} onClick={props.onCapture} /></Show>
        <Button size="sm" variant="ghost" icon={Trash2} disabled={locked()} aria-label={i18n.t('uiCopy.plugin.creation.removeComment', { number: props.activeIndex + 1 })} onClick={() => props.onRemove(props.activeIndex)} />
      </>}
      references={<>
        <Show when={props.draft.comments.length > 1}><div class="plugin-comment-number-strip" role="group" aria-label={i18n.t('uiCopy.plugin.creation.comments')}>
          <For each={props.draft.comments}>{(_, index) => <button type="button" aria-pressed={props.activeIndex === index()} disabled={locked()}
            aria-label={i18n.t('uiCopy.plugin.creation.commentNumber', { number: index() + 1 })} onClick={() => props.onSelect(index())}>{index() + 1}</button>}</For>
        </div></Show>
        <button type="button" class="plugin-comment-attachment" disabled={!attachmentURL() || props.preparing || locked()}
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
      </button>
      <div class="plugin-comment-target-line"><span title={active().target?.text}>{active().target ? `${active().target!.tag}${active().target!.text ? ` · ${active().target!.text}` : ''}` : i18n.t('uiCopy.plugin.creation.imageRegion')}</span>
        <Button size="sm" variant="ghost" icon={Plus} disabled={!url() || locked() || props.draft.comments.length >= PLUGIN_COMMENT_LIMIT}
          aria-label={i18n.t('uiCopy.plugin.creation.addComment')} onClick={() => { setAdding(true); setInspecting(true); }} />
      </div>
      </>}
      feedback={<Show when={props.error} fallback={<Show when={props.draft.comments.some((comment, index) => index !== props.activeIndex && !comment.text.trim())}><p class="text-xs text-muted-foreground">{i18n.t('uiCopy.plugin.creation.commentsIncomplete')}</p></Show>}><p class="plugin-snapshot-error" role="alert">{props.error}</p></Show>}
    />
    <Dialog open={inspecting()} onOpenChange={open => { setInspecting(open); if (!open) { setAdding(false); editor?.focus({ preventScroll: true }); } }}
      title={i18n.t('uiCopy.plugin.creation.screenshotAttachment')} closeLabel={i18n.t('uiCopy.plugin.creation.commentClose')}
      class="plugin-comment-detail" contentClass="plugin-comment-detail-content" globalZIndex={ENV_APP_FLOATING_LAYER.productModal} escapeKeyPhase="bubble"
      footer={<div class="plugin-comment-detail-footer">
        <PluginCommentActions hasDraft canUndo={props.canUndo} canRedo={props.canRedo} busy={locked()}
          onUndo={props.onUndo} onRedo={props.onRedo} onDiscard={props.onDiscard} />
        <Show when={props.error} fallback={<Show when={props.draft.comments.some(comment => !comment.text.trim())}><span>{i18n.t('uiCopy.plugin.creation.commentsIncomplete')}</span></Show>}>
          <span class="plugin-snapshot-error" role="alert">{props.error}</span>
        </Show>
        <Button size="sm" icon={MessageSquare} loading={props.sending} disabled={!props.sendable} onClick={props.onSubmit}>{submitLabel()}</Button>
      </div>}>
      <div class="plugin-snapshot-toolbar">
        <span class="plugin-snapshot-coordinate">{coordinateLabel()}</span>
        <div>
          <Button size="sm" variant="ghost" icon={ZoomOut} aria-label={i18n.t('uiCopy.plugin.creation.zoomOut')} disabled={zoom() <= 1} onClick={() => setZoom(value => Math.max(1, value - .5))} />
          <Button size="sm" variant="ghost" icon={ZoomIn} aria-label={i18n.t('uiCopy.plugin.creation.zoomIn')} disabled={zoom() >= 4} onClick={() => setZoom(value => Math.min(4, value + .5))} />
          <Button size="sm" variant="ghost" icon={Hand} aria-label={i18n.t('uiCopy.plugin.creation.panImage')} aria-pressed={panning()} disabled={zoom() <= 1} onClick={() => setPanning(value => !value)} />
          <Button size="sm" variant="ghost" icon={showAnnotation() ? Eye : EyeOff} aria-label={i18n.t('uiCopy.plugin.creation.toggleAnnotation')} aria-pressed={showAnnotation()} onClick={() => setShowAnnotation(value => !value)} />
        </div>
      </div>
      <div class="plugin-comment-review-layout"><div class="plugin-snapshot-image">
        <Show when={props.draft.capture && url()}>
          <ImageAnnotationSurface src={url()} width={props.draft.capture!.width} height={props.draft.capture!.height} label={i18n.t('uiCopy.plugin.creation.frozenFrame')}
            annotation={adding() ? undefined : active().annotation} annotations={annotations()} activeIndex={adding() ? undefined : props.activeIndex}
            marker={adding() ? props.draft.comments.length + 1 : props.activeIndex + 1}
            onSelect={index => { setAdding(false); props.onSelect(index); detailEditor?.focus({ preventScroll: true }); }}
            onChange={annotation => { if (adding()) { props.onAdd(annotation); setAdding(false); } else props.onAnnotation(annotation); detailEditor?.focus({ preventScroll: true }); }} disabled={annotationDisabled()} panning={annotationPanning()} zoom={zoom()} showAnnotation={showAnnotation()} />
        </Show>
      </div>
      <aside class="plugin-comment-review-sidebar" aria-label={i18n.t('uiCopy.plugin.creation.comments')}>
        <ol class="plugin-comment-list"><For each={props.draft.comments}>{(comment, index) => <li data-active={!adding() && props.activeIndex === index()}>
          <button type="button" disabled={locked()} aria-pressed={!adding() && props.activeIndex === index()} onClick={() => { setAdding(false); props.onSelect(index()); detailEditor?.focus({ preventScroll: true }); }}>
            <span class="plugin-comment-number">{index() + 1}</span><span>{comment.text || i18n.t('uiCopy.plugin.creation.commentPlaceholder')}</span>
          </button>
          <Button size="sm" variant="ghost" icon={Trash2} disabled={locked()} aria-label={i18n.t('uiCopy.plugin.creation.removeComment', { number: index() + 1 })} onClick={() => props.onRemove(index())} />
        </li>}</For></ol>
        <Button size="sm" variant="ghost" icon={Plus} disabled={locked() || props.draft.comments.length >= PLUGIN_COMMENT_LIMIT} aria-pressed={adding()} onClick={() => { setAdding(true); setPanning(false); setShowAnnotation(true); }}>{i18n.t('uiCopy.plugin.creation.addComment')}</Button>
        <Show when={!adding()} fallback={<p class="plugin-comment-detail-hint">{i18n.t('uiCopy.plugin.creation.placeCommentHint')}</p>}>
          <label class="plugin-comment-detail-editor"><span>{i18n.t('uiCopy.plugin.creation.commentNumber', { number: props.activeIndex + 1 })}</span>
            <textarea ref={detailEditor} value={active().text} maxLength={4000} disabled={locked()} placeholder={i18n.t('uiCopy.plugin.creation.commentPlaceholder')}
              onInput={event => props.onText(event.currentTarget.value)} />
          </label>
          <p class="plugin-comment-detail-hint">{active().target ? i18n.t('uiCopy.plugin.creation.commentTarget') : i18n.t('uiCopy.plugin.creation.imageRegion')}</p>
        </Show>
      </aside></div>
      <p class="plugin-comment-detail-hint">{i18n.t('uiCopy.plugin.creation.annotationHint')}</p>
    </Dialog>
  </>;
}
