import { For, Show, createEffect, createMemo, createSignal, onCleanup, type JSX } from 'solid-js';
import { ImageAnnotationSurface, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import { Camera, MessageSquare, ZoomIn, ZoomOut, Eye, EyeOff, Hand, Maximize2, Plus, Trash2, X, Scan } from 'lucide-solid';
import { Button, Dialog, PromptCard } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { PLUGIN_COMMENT_LIMIT, pluginCommentRegions, type PluginCommentSnapshot } from './pluginCommentSnapshot';
import { PluginCommentActions } from './PluginCommentToolbar';

export function PluginSnapshotComment(props: {
  open: boolean;
  reviewOpen: boolean;
  onReviewOpenChange: (open: boolean) => void;
  owner?: HTMLElement;
  dock?: HTMLElement;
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
  // Preserve the last visible content through shared PromptCard/Dialog exits.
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
  const [geometryRevision, setGeometryRevision] = createSignal(0);
  createEffect(() => {
    const owner = props.owner;
    if (!owner) return;
    const measure = () => setGeometryRevision(value => value + 1);
    const observer = new ResizeObserver(measure); observer.observe(owner);
    if (props.dock) observer.observe(props.dock);
    window.addEventListener('scroll', measure, true);
    onCleanup(() => { observer.disconnect(); window.removeEventListener('scroll', measure, true); });
  });
  const avoidRegions = createMemo(() => {
    geometryRevision();
    if (props.dock) return [];
    const capture = draft().capture, bounds = props.owner?.getBoundingClientRect();
    if (!capture || !bounds) return [];
    const scale = Math.min(bounds.width / capture.width, bounds.height / capture.height);
    const left = bounds.left + (bounds.width - capture.width * scale) / 2, top = bounds.top + (bounds.height - capture.height * scale) / 2;
    const ordered = regions(), index = markerIndex();
    const preferred = index >= 0 ? [ordered[index], ...ordered.filter((_, i) => i !== index)] : ordered;
    return preferred.map(({ annotation: region }) => ({
      x: left + region.x * scale - (region.kind === 'point' ? 12 : 0),
      y: top + region.y * scale - 24,
      width: region.kind === 'rectangle' ? region.width * scale : 24,
      height: (region.kind === 'rectangle' ? region.height * scale : 12) + 24,
    }));
  });
  const cardAnchor = createMemo(() => {
    geometryRevision();
    const dock = props.dock?.getBoundingClientRect();
    return dock ? { x: dock.left, y: dock.top } : props.anchor;
  });
  let detailEditor: HTMLTextAreaElement | undefined;
  const inspecting = () => props.open && props.reviewOpen;
  const setInspecting = props.onReviewOpenChange;
  const cardOpen = createMemo(() => props.open && !inspecting());
  const [zoom, setZoom] = createSignal(1);
  const [showAnnotation, setShowAnnotation] = createSignal(true);
  const [panning, setPanning] = createSignal(false);
  let editor: HTMLTextAreaElement | undefined;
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
  const attachment = createMemo(() => regions().length <= 1 ? {
    label: i18n.t('uiCopy.plugin.creation.uploadScreenshot'), accept: 'image/png',
    onFiles: (files: File[]) => { if (!locked() && files[0]) props.onUpload(files[0]); },
  } : undefined);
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
    <div class="plugin-comment-region-chips" role="group" aria-label={i18n.t('uiCopy.plugin.creation.regions')}>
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
    <PromptCard open={cardOpen()} owner={props.dock ?? props.owner} anchor={cardAnchor()} avoidRegions={avoidRegions()} zIndex={ENV_APP_FLOATING_LAYER.windowBase} class="plugin-snapshot-comment"
      title={i18n.t('uiCopy.plugin.creation.comment')} icon={<MessageSquare size={16} />} closeLabel={i18n.t('uiCopy.plugin.creation.commentClose')}
      value={active().text} onValueChange={text => props.onText(text.slice(0, 4000))} inputLabel={i18n.t('uiCopy.plugin.creation.commentPlaceholder')}
      placeholder={i18n.t('uiCopy.plugin.creation.commentPlaceholder')} editorRef={element => { editor = element; }}
      submitLabel={submitLabel()} onSubmit={props.onSubmit} onClose={() => { if (!inspecting()) props.onClose(); }}
      busy={props.sending} submitDisabled={!props.sendable}
      containsTarget={target => target instanceof Element && Boolean(target.closest('.plugin-comment-detail, .plugin-comment-frozen-canvas, .plugin-comment-capture-plane, .plugin-comment-toolbar'))}
      attachment={attachment()}
      tools={<>
        <Button size="sm" variant="ghost" icon={Plus} class="plugin-comment-add" disabled={!url() || locked() || regions().length >= PLUGIN_COMMENT_LIMIT}
          onClick={props.onNewComment}>{i18n.t('uiCopy.plugin.creation.addComment')}</Button>
        <Show when={!draft().capture}><Button size="sm" variant="ghost" icon={Camera} aria-label={i18n.t('uiCopy.plugin.creation.retakeScreenshot')} disabled={locked()} onClick={props.onCapture} /></Show>
        <Button size="sm" variant="ghost" icon={Trash2} disabled={locked()} aria-label={i18n.t('uiCopy.plugin.creation.removeComment', { number: activeIndex() + 1 })} onClick={() => props.onRemove(activeIndex())} />
      </>}
      references={<>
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
      </>}
      feedback={<Show when={props.error}><p class="plugin-snapshot-error" role="alert">{props.error}</p></Show>}
    />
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
      <div class="plugin-comment-review-layout" data-flower-capture-exclude><div class="plugin-snapshot-image">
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
