import { Show, createEffect, createMemo, createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import { ImageAnnotationSurface, type ImageAnnotation } from '@floegence/floe-webapp-core/image-annotation';
import { Camera, X, ArrowUp, ZoomIn, ZoomOut, Eye, EyeOff, Upload, Hand } from 'lucide-solid';
import { Button, FeedbackIndicator } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import type { PluginCommentSnapshot } from './pluginCommentSnapshot';

export function PluginSnapshotComment(props: {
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
  const [zoom, setZoom] = createSignal(1);
  const [showAnnotation, setShowAnnotation] = createSignal(true);
  const [panning, setPanning] = createSignal(false);
  let upload!: HTMLInputElement;
  let panel!: HTMLElement;
  onMount(() => {
    const previous = document.activeElement;
    panel.focus({ preventScroll: true });
    onCleanup(() => { if (panel.contains(document.activeElement) && previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true }); });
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
  const panEnabled = createMemo(() => panning() && zoom() > 1);
  const annotation = () => props.draft.capture?.annotation;
  const coordinateLabel = () => {
    const value = annotation();
    return value ? `① ${Math.round(value.x)}, ${Math.round(value.y)}${value.kind === 'rectangle' ? ` · ${Math.round(value.width)} × ${Math.round(value.height)}` : ''}` : '';
  };
  return <section ref={panel} tabindex={-1} class="plugin-snapshot-comment" data-flower-capture-exclude role="dialog" aria-modal="false" aria-label={i18n.t('uiCopy.plugin.creation.comment')}
    onKeyDown={event => {
      if (event.isComposing) return;
      if (event.key === 'Escape') { event.stopPropagation(); if (!props.sending) props.onClose(); }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && props.sendable) { event.preventDefault(); props.onSubmit(); }
    }}>
    <div class="plugin-snapshot-toolbar">
      <span>{i18n.t('uiCopy.plugin.creation.frozenFrame')}</span>
      <div>
        <Button size="sm" variant="ghost" icon={ZoomOut} aria-label={i18n.t('uiCopy.plugin.creation.zoomOut')} disabled={zoom() <= 1} onClick={() => setZoom(value => Math.max(1, value - .5))} />
        <Button size="sm" variant="ghost" icon={ZoomIn} aria-label={i18n.t('uiCopy.plugin.creation.zoomIn')} disabled={zoom() >= 4} onClick={() => setZoom(value => Math.min(4, value + .5))} />
        <Button size="sm" variant="ghost" icon={Hand} aria-label={i18n.t('uiCopy.plugin.creation.panImage')} aria-pressed={panning()} disabled={zoom() <= 1} onClick={() => setPanning(value => !value)} />
        <Button size="sm" variant="ghost" icon={showAnnotation() ? Eye : EyeOff} aria-label={i18n.t('uiCopy.plugin.creation.toggleAnnotation')} aria-pressed={showAnnotation()} onClick={() => setShowAnnotation(value => !value)} />
        <Button size="sm" variant="ghost" icon={Camera} aria-label={i18n.t('uiCopy.plugin.creation.retakeScreenshot')} disabled={locked()} onClick={props.onCapture} />
        <Button size="sm" variant="ghost" icon={Upload} aria-label={i18n.t('uiCopy.plugin.creation.uploadScreenshot')} disabled={locked()} onClick={() => upload.click()} />
      </div>
      <Button size="sm" variant="ghost" icon={X} aria-label={i18n.t('uiCopy.plugin.creation.commentClose')} disabled={props.sending} onClick={props.onClose} />
    </div>
    <input ref={upload} type="file" accept="image/png" hidden onChange={event => { const file = event.currentTarget.files?.[0]; if (file) props.onUpload(file); event.currentTarget.value = ''; }} />
    <div class="plugin-snapshot-image">
      <Show when={props.draft.capture && url()} fallback={<div class="plugin-snapshot-empty"><Camera size={28} /><p>{i18n.t('uiCopy.plugin.creation.captureHint')}</p></div>}>
        <ImageAnnotationSurface src={url()} width={props.draft.capture!.width} height={props.draft.capture!.height} label={i18n.t('uiCopy.plugin.creation.frozenFrame')}
          annotation={props.draft.capture!.annotation} onChange={props.onAnnotation} disabled={locked() || !showAnnotation()} panning={panEnabled()} zoom={zoom()} showAnnotation={showAnnotation()} />
      </Show>
    </div>
    <div class="plugin-snapshot-editor">
      <Show when={props.error}><p class="plugin-snapshot-error" role="alert">{props.error}</p></Show>
      <p>{i18n.t('uiCopy.plugin.creation.annotationHint')}</p>
      <textarea value={props.draft.text} maxLength={4000} rows={2} disabled={props.sending} aria-label={i18n.t('uiCopy.plugin.creation.commentPlaceholder')}
        placeholder={i18n.t('uiCopy.plugin.creation.commentPlaceholder')} onInput={event => props.onText(event.currentTarget.value)} />
      <div class="plugin-snapshot-actions">
        <Show when={props.draft.capture}><div class="plugin-snapshot-thumbnail"><Show when={annotatedURL()}><img src={annotatedURL()} alt={i18n.t('uiCopy.plugin.creation.sentScreenshot')} /></Show></div></Show>
        <span class="plugin-snapshot-coordinate"><span>{props.draft.capture?.version}</span><span>{coordinateLabel()}</span></span>
        <FeedbackIndicator entries={props.capturing || props.preparing ? [{ id: 'preparing', severity: 'info', summary: i18n.t('uiCopy.plugin.creation.preparingScreenshot') }] : []}
          label={i18n.t('uiCopy.plugin.creation.preparingScreenshot')} closeLabel={i18n.t('uiCopy.plugin.creation.commentClose')} restoreFocus={() => panel} size="sm" />
        <Button size="sm" icon={ArrowUp} aria-label={i18n.t('uiCopy.plugin.creation.sendComment')} title={i18n.t('uiCopy.plugin.creation.commentShortcut')} disabled={!props.sendable} loading={props.sending} onClick={props.onSubmit}>{i18n.t('uiCopy.plugin.creation.sendComment')}</Button>
      </div>
    </div>
  </section>;
}
