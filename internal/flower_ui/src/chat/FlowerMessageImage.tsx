import { FileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import type { Component } from 'solid-js';
import { createEffect, createSignal, onCleanup, Show } from 'solid-js';

export type FlowerMessageImageProps = Readonly<{
  src: string;
  alt: string;
  name: string;
  unavailableLabel: string;
  load: (url: string, signal: AbortSignal) => Promise<Blob>;
  onOpen: (displayedLocal?: Blob) => void;
  thumbnail?: boolean;
  localImage?: Blob;
  staged?: boolean;
  retryLabel?: string;
  onDecoded?: () => void;
}>;

export const FlowerMessageImage: Component<FlowerMessageImageProps> = (props) => {
  const [objectURL, setObjectURL] = createSignal('');
  const [failed, setFailed] = createSignal(false);
  const [revision, retry] = createSignal(0);
  let displayedLocal: Blob | undefined;
  let loadingElement: HTMLDivElement | undefined;

  const image = (url: () => string) => (
    <img src={url()} alt={props.alt} onLoad={event => { event.currentTarget.dataset.flowerMediaLoaded = ''; }} onError={() => setFailed(true)} />
  );

  createEffect(() => {
    const src = props.src;
    const local = props.localImage;
    const staged = props.staged;
    revision();
    setObjectURL('');
    setFailed(false);
    if (!src) return;

    const controller = new AbortController();
    let activeObjectURL = '';
    let localURL = local ? URL.createObjectURL(local) : '';
    displayedLocal = local;
    if (localURL) setObjectURL(localURL);
    let observer: IntersectionObserver | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const load = async () => {
      attempts++;
      try {
        const blob = await props.load(src, controller.signal);
        if (controller.signal.aborted) return;
        if (!blob.type.startsWith('image/')) throw new Error('Invalid attachment image.');
        activeObjectURL = URL.createObjectURL(blob);
        if (localURL) {
          const candidate = new Image();
          candidate.src = activeObjectURL;
          await candidate.decode();
          if (controller.signal.aborted) return;
        }
        setObjectURL(activeObjectURL);
        if (localURL) {
          URL.revokeObjectURL(localURL);
          localURL = '';
          displayedLocal = undefined;
          props.onDecoded?.();
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error && typeof error === 'object' && 'status' in error && error.status === 503) {
          if (attempts < 3) {
            timer = setTimeout(() => void load(), attempts * 350);
            return;
          }
          if (localURL) return;
        }
        setFailed(true);
      }
    };

    // A changed source reinstalls the loading shell. Observe after that DOM
    // handoff; the previous shell may already be detached after a loaded image.
    queueMicrotask(() => {
      if (controller.signal.aborted || (staged && localURL)) return;
      if (!localURL && typeof IntersectionObserver === 'function' && loadingElement?.isConnected) {
        observer = new IntersectionObserver((entries) => {
          if (!attempts && entries.some((entry) => entry.isIntersecting)) { observer?.disconnect(); void load(); }
        }, { rootMargin: '240px' });
        observer.observe(loadingElement);
      } else {
        load();
      }
    });

    onCleanup(() => {
      controller.abort();
      clearTimeout(timer);
      observer?.disconnect();
      if (localURL) URL.revokeObjectURL(localURL);
      if (activeObjectURL) URL.revokeObjectURL(activeObjectURL);
    });
  });

  return (
    <Show
      when={!failed() && objectURL()}
      fallback={(
        <Show
          when={failed()}
          fallback={<div ref={loadingElement} class="flower-message-image" data-loading="true" aria-hidden="true" />}
        >
          <div class="flower-message-file" data-image-fallback="true" role={props.retryLabel && !props.thumbnail ? 'group' : 'img'} aria-label={`${props.unavailableLabel}: ${props.alt || props.name}`}>
            <FileItemIcon size={24} item={{ name: props.name, type: 'file' }} class="size-6 shrink-0" />
            <span class="flower-message-file-copy">
              <span class="flower-message-file-name">{props.name}</span>
              <span class="flower-message-file-meta">{props.unavailableLabel}</span>
              <Show when={props.retryLabel && !props.thumbnail}><button type="button" class="flower-queued-turn-action" onClick={() => retry(value => value + 1)}>{props.retryLabel}</button></Show>
            </span>
          </div>
        </Show>
      )}
    >
      {(url) => (
        <Show when={!props.thumbnail} fallback={<span class="flower-message-image">{image(url)}</span>}>
        <a
          class="flower-message-image"
          href={url()}
          onClick={(event) => {
            event.preventDefault();
            props.onOpen(displayedLocal);
          }}
        >
          {image(url)}
        </a>
        </Show>
      )}
    </Show>
  );
};
