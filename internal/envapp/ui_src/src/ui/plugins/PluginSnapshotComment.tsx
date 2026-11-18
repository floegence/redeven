import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import { ImageAnnotationSurface, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import { ArrowUp, Camera, GripHorizontal, MessageSquare, ZoomIn, ZoomOut, Eye, EyeOff, Hand, Maximize2, Plus, Trash2, X, Scan } from 'lucide-solid';
import { Button, Dialog, FloatingWindow } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { PLUGIN_COMMENT_LIMIT, pluginCommentRegions, type PluginCommentSnapshot } from './pluginCommentSnapshot';
import { PluginCommentActions } from './PluginCommentToolbar';
import { retainCommentRelease } from './pluginCommentPointer';

const windowSize = { width: 344, height: 328 };
const inset = 8;
// Choose a berth only on entry. Floe owns every subsequent move and viewport clamp.
export function initialCommentWindowPosition(owner: HTMLElement, area = { x: .5, y: .4, width: 0, height: 0 }) {
  const frame = owner.getBoundingClientRect();
  const left = frame.left + area.x * frame.width, right = left + area.width * frame.width;
  const top = frame.top + area.y * frame.height, bottom = top + area.height * frame.height;
  const width = Math.min(frame.width - inset * 2, windowSize.width), height = windowSize.height;
  const clampX = (x: number) => Math.max(frame.left + inset, Math.min(x, frame.right - width - inset));
  const clampY = (y: number) => Math.max(frame.top + inset, Math.min(y, Math.min(frame.bottom, innerHeight) - height - inset));
  if (right + 12 + width <= frame.right - inset) return { x: right + 12, y: clampY(top) };
  const workspace = owner.closest('.plugin-creation-workspace-body')?.getBoundingClientRect();
  if (workspace && workspace.left < frame.left && workspace.left + inset + windowSize.width < left - 12) {
    return { x: Math.max(workspace.left + inset, frame.left - windowSize.width - inset), y: clampY(top) };
  }
  if (left - 12 - width >= frame.left + inset) return { x: left - 12 - width, y: clampY(top) };
  return { x: clampX(left), y: clampY(Math.min(frame.bottom, innerHeight) - bottom >= top - frame.top ? bottom + 12 : top - height - 12) };
}

export function PluginSnapshotComment(props: {
  open: boolean;
  reviewOpen: boolean;
  onReviewOpenChange: (open: boolean) => void;
  owner?: HTMLElement;
  anchor?: { x: number; y: number };
  draft: PluginCommentSnapshot;
  activeIndex: number;
  activeRegion: number;
  onNewComment: () => void;
  onContinue: () => void;
  onRemoveRegion: (region: number) => void;
  onSelect: (index: number, region?: number) => void;
  onAdd: (annotation: ImageAnnotation, newComment?: boolean) => void;
  onRemove: (index: number) => void;
  capturing: boolean;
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
  // Keep the last visible content throughout the window and dialog exits.
  const presentation = createMemo<{ draft: PluginCommentSnapshot; index: number; region: number; annotated?: File }>(previous => props.open || !previous
    ? { draft: props.draft, index: props.activeIndex, region: props.activeRegion, annotated: props.annotated } : previous);
  const draft = () => presentation().draft;
  const activeIndex = () => presentation().index;
  const [url, setURL] = createSignal('');
  const [annotatedURL, setAnnotatedURL] = createSignal('');
  let displayedAnnotationURL = '';
  onCleanup(() => { if (displayedAnnotationURL) URL.revokeObjectURL(displayedAnnotationURL); });
  const [adding, setAdding] = createSignal<'region' | 'comment' | false>(false);
  const active = () => draft().comments[activeIndex()] ?? draft().comments[0]!;
  const regions = () => pluginCommentRegions(draft());
  const annotations = () => regions().map(region => region.annotation);
  const currentRegion = () => active().regions[presentation().region];
  const markerIndex = () => regions().findIndex(region => region.commentIndex === activeIndex() && region.regionIndex === presentation().region);
  let detailEditor: HTMLTextAreaElement | undefined;
  const inspecting = () => props.open && props.reviewOpen;
  const setInspecting = props.onReviewOpenChange;
  const cardOpen = createMemo(() => props.open && !inspecting());
  const [zoom, setZoom] = createSignal(1);
  const [showAnnotation, setShowAnnotation] = createSignal(true);
  const [panning, setPanning] = createSignal(false);
  let editor: HTMLTextAreaElement | undefined;
  const [chipList, setChipList] = createSignal<HTMLDivElement>();
  createEffect(() => {
    const list = chipList(), index = presentation().region;
    if (!cardOpen() || !list) return;
    const frame = requestAnimationFrame(() => {
      const chip = list.children[index];
      if (!chip || !list.isConnected) return;
      const item = chip.getBoundingClientRect(), box = list.getBoundingClientRect();
      list.scrollTop += item.top < box.top ? item.top - box.top : Math.max(0, item.bottom - box.bottom);
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  const activeID = createMemo(() => active().id);
  createEffect(() => {
    const id = activeID(), region = presentation().region, detail = inspecting(), open = props.open;
    queueMicrotask(() => {
      if (open && props.open && activeID() === id && presentation().region === region && !props.sending) (detail ? detailEditor : editor)?.focus({ preventScroll: true });
    });
  });
  createEffect(() => { if (!inspecting()) setAdding(false); });
  const originalFile = createMemo(() => draft().capture?.original);
  createEffect(() => {
    const original = originalFile();
    if (!original) { setURL(''); return; }
    const objectURL = URL.createObjectURL(original); setURL(objectURL); setAnnotatedURL(''); setZoom(1); setPanning(false);
    onCleanup(() => URL.revokeObjectURL(objectURL));
  });
  const annotatedFile = createMemo(() => presentation().annotated);
  createEffect(() => {
    const file = annotatedFile();
    if (!file) return;
    const objectURL = URL.createObjectURL(file), image = new Image();
    let current = true;
    image.src = objectURL;
    void image.decode().then(() => {
      if (!current) return;
      const previous = displayedAnnotationURL;
      displayedAnnotationURL = objectURL; setAnnotatedURL(objectURL);
      if (previous) URL.revokeObjectURL(previous);
    }).catch(() => { URL.revokeObjectURL(objectURL); });
    onCleanup(() => { current = false; if (objectURL !== displayedAnnotationURL) URL.revokeObjectURL(objectURL); });
  });
  const locked = () => props.capturing || props.sending;
  const attachmentURL = createMemo(() => annotatedURL() || url());
  const annotationDisabled = createMemo(() => locked() || !showAnnotation());
  const annotationPanning = createMemo(() => panning() && zoom() > 1);
  const reviewAnnotation = createMemo(() => adding() ? undefined : currentRegion()?.annotation);
  const reviewActiveIndex = createMemo(() => adding() || markerIndex() < 0 ? undefined : markerIndex());
  const reviewMarker = createMemo(() => adding() || markerIndex() < 0 ? regions().length + 1 : markerIndex() + 1);
  const submitLabel = createMemo(() => draft().comments.length > 1
    ? i18n.t('uiCopy.plugin.creation.sendComments', { count: draft().comments.length })
    : i18n.t('uiCopy.plugin.creation.sendComment'));
  let fileInput: HTMLInputElement | undefined;
  let composing = false;
  const upload = (file?: File) => { if (file && !locked() && regions().length <= 1) props.onUpload(file); };
  const targetLabel = () => {
    const target = currentRegion()?.target;
    return target && `${target.tag}${target.text ? ` · ${target.text}` : ''}`;
  };
  const previewRatio = () => {
    const capture = draft().capture;
    return capture ? capture.width / capture.height : (props.owner?.clientWidth || 1) / (props.owner?.clientHeight || 1);
  };
  const coordinateLabel = () => {
    const capture = draft().capture, value = currentRegion()?.annotation;
    if (!value) return '';
    if (value.kind === 'rectangle' && value.x === 0 && value.y === 0 && value.width === capture!.width && value.height === capture!.height) return i18n.t('uiCopy.plugin.creation.wholePreview');
    return `${markerIndex() + 1} · ${Math.round(value.x)}, ${Math.round(value.y)}${value.kind === 'rectangle' ? ` · ${Math.round(value.width)} × ${Math.round(value.height)}` : ''}`;
  };
  const regionControls = (detail = false) => <div class="plugin-comment-region-controls">
    <div class="plugin-comment-region-chips" ref={el => { if (!detail) setChipList(el); }} role="group" aria-label={i18n.t('uiCopy.plugin.creation.regions')}>
      <For each={active().regions}>{(_, regionIndex) => {
        const number = () => regions().findIndex(region => region.commentIndex === activeIndex() && region.regionIndex === regionIndex()) + 1;
        return <span class="plugin-comment-region-chip" data-active={presentation().region === regionIndex()}>
          <button type="button" disabled={locked()} aria-pressed={presentation().region === regionIndex()}
            aria-label={i18n.t('uiCopy.plugin.creation.selectRegion', { number: number() })} onClick={() => props.onSelect(activeIndex(), regionIndex())}>{number()}</button>
          <button type="button" disabled={locked()} aria-label={i18n.t('uiCopy.plugin.creation.removeRegion', { number: number() })}
            onClick={() => props.onRemoveRegion(regionIndex())}><X size={11} /></button>
        </span>;
      }}</For>
    </div>
    <Button size="sm" variant="ghost" icon={Scan} disabled={locked() || !url() || regions().length >= PLUGIN_COMMENT_LIMIT}
      onClick={() => { if (detail) { setAdding('region'); setPanning(false); setShowAnnotation(true); } else props.onContinue(); }}>{i18n.t('uiCopy.plugin.creation.addRegion')}</Button>
  </div>;
  return <>
    <Show when={props.anchor} keyed>{origin => <FloatingWindow open={cardOpen()} onOpenChange={open => { if (!open && !props.sending) props.onClose(); }}
      defaultPosition={origin} defaultSize={windowSize} maxSize={windowSize} minSize={windowSize} resizable={false} maximizable={false}
      boundary={props.owner?.closest<HTMLElement>('.plugin-creation-workspace-body')} viewportInsets={{ top: inset, right: inset, bottom: inset, left: inset }}
      zIndex={ENV_APP_FLOATING_LAYER.windowBase} class="plugin-snapshot-comment" title={i18n.t('uiCopy.plugin.creation.comment')}
      titleContent={<span class="plugin-comment-window-title" title={i18n.t('uiCopy.plugin.creation.moveCommentWindow')}><MessageSquare size={15} aria-hidden="true" />{i18n.t('uiCopy.plugin.creation.comment')}<GripHorizontal class="plugin-comment-window-grip" aria-hidden="true" size={15} /></span>}
      labels={{ close: i18n.t('uiCopy.plugin.creation.commentClose'), maximize: i18n.t('uiCopy.plugin.creation.zoomIn'), restore: i18n.t('uiCopy.plugin.creation.zoomOut') }}>
      <div class="plugin-comment-window-body" ref={el => onMount(() => el.closest('[data-floe-geometry-surface]')?.setAttribute('data-flower-capture-exclude', ''))}
        onDragOver={e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }} onDrop={e => { if (e.dataTransfer?.files.length) { e.preventDefault(); upload(e.dataTransfer.files[0]); } }}>
        <Show when={draft().comments.length > 1}><div class="plugin-comment-group-strip" role="group" aria-label={i18n.t('uiCopy.plugin.creation.comments')}>
          <For each={draft().comments}>{(comment, itemIndex) => <button type="button" aria-pressed={activeIndex() === itemIndex()} disabled={locked()}
            aria-label={i18n.t('uiCopy.plugin.creation.commentNumber', { number: itemIndex() + 1 })} title={comment.text} onClick={() => props.onSelect(itemIndex())}>{comment.text || i18n.t('uiCopy.plugin.creation.commentNumber', { number: itemIndex() + 1 })}</button>}</For>
        </div></Show>
        <div class="plugin-comment-reference">
          <Show when={draft().capture || props.capturing}>
            <button type="button" class="plugin-comment-attachment" style={{ '--preview-ratio': previewRatio() }} disabled={!attachmentURL() || locked()}
              title={[i18n.t('uiCopy.plugin.creation.inspectScreenshot'), targetLabel(), coordinateLabel()].filter(Boolean).join(' · ')}
              aria-label={i18n.t('uiCopy.plugin.creation.inspectScreenshot')} onClick={() => setInspecting(true)}>
              <Show when={attachmentURL()} fallback={<Camera aria-hidden="true" size={18} />}>
                <img src={attachmentURL()} alt={i18n.t('uiCopy.plugin.creation.sentScreenshot')} />
                <span class="plugin-comment-attachment-expand" aria-hidden="true"><Maximize2 size={12} /></span>
              </Show>
            </button>
          </Show>
          {regionControls()}
        </div>
        <textarea class="floe-prompt-card-input" rows={2} ref={el => { editor = el; composing = false; }} value={active().text} maxLength={4000} disabled={props.sending}
          aria-label={i18n.t('uiCopy.plugin.creation.commentPlaceholder')} placeholder={i18n.t('uiCopy.plugin.creation.commentPlaceholder')}
          onInput={e => props.onText(e.currentTarget.value)} onCompositionStart={() => { composing = true; }} onCompositionEnd={e => { composing = false; props.onText(e.currentTarget.value); }}
          onPaste={e => { if (regions().length <= 1 && e.clipboardData?.files.length) { e.preventDefault(); upload(e.clipboardData.files[0]); } }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !composing) { e.preventDefault(); if (props.sendable) props.onSubmit(); } }} />
        <Show when={props.error}><p class="plugin-snapshot-error" role="alert">{props.error}</p></Show>
        <div class="floe-prompt-card-actions">
          <Show when={regions().length <= 1}><input type="file" ref={fileInput} hidden accept="image/png" onChange={e => { upload(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
            <Button size="sm" variant="ghost" icon={Plus} disabled={locked()} aria-label={i18n.t('uiCopy.plugin.creation.uploadScreenshot')} onClick={() => fileInput?.click()} /></Show>
          <Show when={!draft().capture}><Button size="sm" variant="ghost" icon={Camera} aria-label={i18n.t('uiCopy.plugin.creation.retakeScreenshot')} disabled={locked()} onClick={props.onCapture} /></Show>
          <Button size="sm" variant="ghost" icon={Trash2} disabled={locked()} aria-label={i18n.t('uiCopy.plugin.creation.removeComment', { number: activeIndex() + 1 })} onClick={() => props.onRemove(activeIndex())} />
          <Button size="sm" variant="ghost" icon={Plus} class="plugin-comment-add" disabled={!url() || locked() || regions().length >= PLUGIN_COMMENT_LIMIT} onClick={props.onNewComment}>{i18n.t('uiCopy.plugin.creation.addComment')}</Button>
          <Button size="sm" icon={ArrowUp} class="floe-prompt-card-submit" aria-label={submitLabel()} title={submitLabel()} loading={props.sending} disabled={!props.sendable} onClick={props.onSubmit} />
        </div>
      </div>
    </FloatingWindow>}</Show>
    <Dialog open={inspecting()} onOpenChange={open => { setInspecting(open); if (!open) { setAdding(false); editor?.focus({ preventScroll: true }); } }}
      title={i18n.t('uiCopy.plugin.creation.screenshotAttachment')} closeLabel={i18n.t('uiCopy.plugin.creation.commentClose')}
      class="plugin-comment-detail" contentClass="plugin-comment-detail-content" globalZIndex={ENV_APP_FLOATING_LAYER.productModal} escapeKeyPhase="bubble"
      footer={<div class="plugin-comment-detail-footer">
        <PluginCommentActions canUndo={props.canUndo} canRedo={props.canRedo} busy={locked()}
          onUndo={props.onUndo} onRedo={props.onRedo} onDiscard={props.onDiscard} />
        <Show when={props.error} fallback={<Show when={draft().comments.some(comment => !comment.text.trim())}><span>{i18n.t('uiCopy.plugin.creation.commentsIncomplete')}</span></Show>}>
          <span class="plugin-snapshot-error" role="alert">{props.error}</span>
        </Show>
        <Button size="sm" icon={MessageSquare} loading={props.sending} disabled={!props.sendable} onClick={props.onSubmit}>{submitLabel()}</Button>
      </div>}>
      <div class="plugin-snapshot-toolbar">
        <span class="plugin-snapshot-coordinate" title={coordinateLabel()}>{Math.round(zoom() * 100)}%<Show when={draft().capture?.version}><span class="plugin-comment-version">v{draft().capture!.version}</span></Show></span>
        <div>
          <Show when={regions().length <= 1}><Button size="sm" variant="ghost" icon={Camera} aria-label={i18n.t('uiCopy.plugin.creation.retakeScreenshot')} disabled={locked()} onClick={props.onCapture} /></Show>
          <Button size="sm" variant="ghost" icon={ZoomOut} aria-label={i18n.t('uiCopy.plugin.creation.zoomOut')} disabled={zoom() <= 1} onClick={() => setZoom(value => Math.max(1, value - .5))} />
          <Button size="sm" variant="ghost" icon={ZoomIn} aria-label={i18n.t('uiCopy.plugin.creation.zoomIn')} disabled={zoom() >= 4} onClick={() => setZoom(value => Math.min(4, value + .5))} />
          <Button size="sm" variant="ghost" icon={Hand} aria-label={i18n.t('uiCopy.plugin.creation.panImage')} aria-pressed={panning()} disabled={zoom() <= 1} onClick={() => setPanning(value => !value)} />
          <Button size="sm" variant="ghost" icon={showAnnotation() ? Eye : EyeOff} aria-label={i18n.t('uiCopy.plugin.creation.toggleAnnotation')} aria-pressed={showAnnotation()} onClick={() => setShowAnnotation(value => !value)} />
        </div>
      </div>
      <div class="plugin-comment-review-layout" data-flower-capture-exclude><div ref={retainCommentRelease} class="plugin-snapshot-image">
        <Show when={draft().capture && url()}>
          <ImageAnnotationSurface src={url()} width={draft().capture!.width} height={draft().capture!.height} label={i18n.t('uiCopy.plugin.creation.frozenFrame')}
            annotation={reviewAnnotation()} annotations={annotations()} activeIndex={reviewActiveIndex()}
            marker={reviewMarker()} cursor="default"
            onSelect={index => { setAdding(false); props.onSelect(regions()[index].commentIndex, regions()[index].regionIndex); detailEditor?.focus({ preventScroll: true }); }}
            onChange={annotation => { if (adding()) { props.onAdd(annotation, adding() === 'comment'); setAdding(false); } else props.onAnnotation(annotation); detailEditor?.focus({ preventScroll: true }); }} disabled={annotationDisabled()} panning={annotationPanning()} zoom={zoom()} showAnnotation={showAnnotation()} />
        </Show>
      </div>
      <aside class="plugin-comment-review-sidebar" aria-label={i18n.t('uiCopy.plugin.creation.comments')}>
        <div class="plugin-comment-list-heading"><strong>{i18n.t('uiCopy.plugin.creation.comments')}</strong><span>{draft().comments.length}</span></div>
        <ol class="plugin-comment-list"><For each={draft().comments}>{(comment, itemIndex) => <li data-active={!adding() && activeIndex() === itemIndex()}>
          <button type="button" disabled={locked()} aria-pressed={!adding() && activeIndex() === itemIndex()} onClick={() => { setAdding(false); props.onSelect(itemIndex()); detailEditor?.focus({ preventScroll: true }); }}>
            <span class="plugin-comment-region-summary">{regions().flatMap((region, index) => region.commentIndex === itemIndex() ? [index + 1] : []).join(', ')}</span><span>{comment.text || i18n.t('uiCopy.plugin.creation.commentPlaceholder')}</span>
          </button>
          <Button size="sm" variant="ghost" icon={Trash2} disabled={locked()} aria-label={i18n.t('uiCopy.plugin.creation.removeComment', { number: itemIndex() + 1 })} onClick={() => props.onRemove(itemIndex())} />
        </li>}</For></ol>
        <Button size="sm" variant="ghost" icon={Plus} disabled={locked() || regions().length >= PLUGIN_COMMENT_LIMIT} aria-pressed={adding() === 'comment'} onClick={() => { setAdding('comment'); setPanning(false); setShowAnnotation(true); }}>{i18n.t('uiCopy.plugin.creation.addComment')}</Button>
        <Show when={!adding()} fallback={<p class="plugin-comment-detail-hint">{i18n.t(adding() === 'region' ? 'uiCopy.plugin.creation.addRegionHint' : 'uiCopy.plugin.creation.placeCommentHint')}</p>}>
          {regionControls(true)}
          <label class="plugin-comment-detail-editor"><span>{i18n.t('uiCopy.plugin.creation.comment')}</span>
            <textarea ref={detailEditor} value={active().text} maxLength={4000} disabled={locked()} placeholder={i18n.t('uiCopy.plugin.creation.commentPlaceholder')}
              onInput={event => props.onText(event.currentTarget.value)} />
          </label>
          <p class="plugin-comment-detail-hint">{currentRegion()?.target ? i18n.t('uiCopy.plugin.creation.commentTarget') : i18n.t('uiCopy.plugin.creation.imageRegion')}</p>
        </Show>
      </aside></div>
      <p class="plugin-comment-detail-hint">{i18n.t('uiCopy.plugin.creation.annotationHint')}</p>
    </Dialog>
  </>;
}
