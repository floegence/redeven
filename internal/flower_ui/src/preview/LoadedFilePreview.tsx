import { createEffect, createSignal, onCleanup, Show, type JSX } from 'solid-js';
import { MarkdownPreviewUnavailable } from '@floegence/floe-webapp-core/chat-media';
import { Button } from '@floegence/floe-webapp-core/ui';
import type { TaskFilesCopy } from '../taskFilesCopy';
import type { FilePreviewLocation } from './fileLinkTarget';
import { isRichFilePreview } from './previewKinds';
import { checkDocumentSize, isHTMLFile, PreviewTooLarge, pagedTextBlob, textPageBytes, TEXT_PAGE_BYTES, type PreviewBlob, type PreviewLoader, type PreviewProgress } from './filePreviewPolicy';
import { PagedTextPreview, PreviewLoading, previewSize } from './PreviewReadControls';

type Content = { blob: PreviewBlob; text: string; url: string; mime: string; sourceText: boolean; seek: (offset: number) => void };

/** A retained tab owns its read. Never resolve an attachment snapshot by path. */
export function LoadedFilePreview(props: {
  source: { name: string; path?: string; mimeType: string; load: PreviewLoader };
  location?: FilePreviewLocation; copy: TaskFilesCopy; active?: boolean; open?: boolean; custom?: boolean; unavailable: string; showError?: boolean;
  children: (content: Content) => JSX.Element;
}) {
  const [content, setContent] = createSignal<Content>();
  const [error, setError] = createSignal<Error>();
  const [progress, setProgress] = createSignal<PreviewProgress>();
  const [request, setRequest] = createSignal<{offset?: number; snapshot?: Blob; source?: typeof props.source}>({});
  const [canceled, setCanceled] = createSignal(false);
  let loading: AbortController | undefined;
  createEffect(() => { if (props.open === false) loading?.abort(); });
  createEffect(() => {
    const source = props.source, read = request(), custom = props.custom;
    const controller = new AbortController(), signal = controller.signal;
    loading = controller;
    let url = '';
    setContent(undefined); setError(undefined); setProgress(undefined); setCanceled(false);
    onCleanup(() => { controller.abort(); if (url) URL.revokeObjectURL(url); });
    void (async () => {
      const snapshot = source === read.source ? read.snapshot : undefined;
      const offset = source === read.source ? read.offset : undefined;
      let blob: PreviewBlob = snapshot ?? await source.load(signal, {offset, progress: p => { if (!signal.aborted) setProgress(p); }});
      signal.throwIfAborted();
      const mime = (blob.type || source.mimeType).split(';', 1)[0].trim().toLowerCase();
      const html = isHTMLFile(source.name, mime);
      const rich = isRichFilePreview(source.name);
      if (html || (rich && !blob.textPage)) checkDocumentSize(blob.size);
      if (blob.textPage && (html || mime !== 'text/plain')) throw new Error('Invalid text page.');
      const fallback = !custom && !rich && source.path && mime === 'application/octet-stream';
      const sourceText = !!fallback && !(new Uint8Array(await blob.slice(0, 4096).arrayBuffer())).some(byte => byte < 9 || byte > 13 && byte < 32);
      // Uploaded files have already been authorized and verified in full. Page
      // the same immutable Blob locally without reloading a mutable path.
      let frozen: Blob | undefined;
      if (!html && !rich && !blob.textPage && blob.size > TEXT_PAGE_BYTES && (mime === 'text/plain' || sourceText)) {
        frozen = blob;
        const start = offset ?? 0;
        const bytes = new Uint8Array(await blob.slice(start, start + TEXT_PAGE_BYTES + 3).arrayBuffer());
        blob = pagedTextBlob(new Blob([textPageBytes(bytes, start)], { type: 'text/plain' }), start, frozen.size);
      }
      const text = blob.textPage
        ? new TextDecoder('utf-8', { ignoreBOM: blob.textPage.offset > 0 }).decode(await blob.arrayBuffer())
        : !custom && !rich && (html || sourceText || mime.startsWith('text/')) ? await blob.text() : '';
      signal.throwIfAborted();
      if (!custom && !html && (mime.startsWith('image/') || mime === 'application/pdf')) url = URL.createObjectURL(blob);
      setContent({blob, text, url, mime, sourceText, seek: offset => setRequest({offset, source, snapshot: frozen})});
    })().catch(reason => {
      if (!signal.aborted) setError(reason instanceof Error ? reason : new Error(props.unavailable));
    });
  });
  const retry = () => setRequest(current => ({ ...current }));
  const failure = () => {
    const reason = error();
    if (reason instanceof PreviewTooLarge) return <div role="alert" class="flower-task-preview-state">{previewSize(reason.size)} · {props.copy.previewLimit}</div>;
    if (reason instanceof MarkdownPreviewUnavailable) return <div class="flower-task-preview-state flower-attachment-preview-error" role="alert"><span>{reason.message}</span>
      <Show when={reason.reveal}>{action => <Button variant="ghost" size="sm" onClick={action().onSelect}>{action().label}</Button>}</Show></div>;
    return <div class="flower-task-preview-state" role="alert"><span>{canceled() ? props.copy.previewCanceled : (props.showError && reason?.message) || props.unavailable}</span>
      <Button variant="ghost" size="sm" disabled={props.open === false} onClick={retry}>{props.copy.retry}</Button></div>;
  };
  return <Show when={!error() && !canceled()} fallback={failure()}>
    <Show when={content()} keyed fallback={<PreviewLoading copy={props.copy} progress={progress()} cancel={() => {loading?.abort(); setCanceled(true);}} />}>
      {value => <Show when={value.blob.textPage} keyed fallback={props.children(value)}>{page =>
        <PagedTextPreview page={page} text={value.text} copy={props.copy} active={props.active} location={props.location} seek={value.seek} />
      }</Show>}
    </Show>
  </Show>;
}
