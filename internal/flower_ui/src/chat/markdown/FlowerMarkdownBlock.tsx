import { Diagram, type DiagramLabels } from '@floegence/floe-webapp-core/diagrams';
import '@floegence/floe-webapp-core/diagrams.css';
import { batch, createEffect, createMemo, createSignal, createRoot, getOwner, onCleanup, Show, untrack } from 'solid-js';
import type { Component, JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { createMarkdownParser, isClosedMarkdownFence } from '@floegence/floe-webapp-core/markdown';
import { cn } from '@floegence/floe-webapp-core';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Check, Copy, ExternalLink } from '@floegence/floe-webapp-core/icons';
import { enhanceCodeBlock } from '@floegence/floe-webapp-core/code-highlight';
import { MarkdownMedia, readMarkdownMediaPlaceholder, type MarkdownMediaLabels, type MarkdownMediaProps } from '@floegence/floe-webapp-core/chat';
import { MarkdownPreviewUnavailable, markdownMediaKind, safeMarkdownMediaURL } from '@floegence/floe-webapp-core/chat-media';

import { writeTextToClipboard } from '../../clipboard';
import { createFlowerMarkdownRenderer, isFlowerHTMLPreviewFence, readFlowerSVGCodePreviewSource } from './markedConfig';
import { FlowerSVGCodePreview } from './FlowerSVGCodePreview';
import { createMarkdownRenderModel } from './streamingMarkdownModel';
import { createIncrementalMarkdownDOM } from './incrementalMarkdownDOM';
import { groupPictureParagraphs, type PictureLayout } from './inlinePictures';
import { previewSize } from '../../preview/filePreviewPolicy';
import { DeferredHTMLPreview, flowerMarkdownFilePath } from './flowerMarkdownMedia';
import { createIncrementalCitations } from './incrementalCitations';
import { enhanceFlowerSourceIcons, flowerLinkIconAttributes, type FlowerSourceIconResolver } from './flowerSourceIcons';
import { createFlowerFileLinkIcons } from './flowerFileLinkIcons';
import { parseFlowerSourceFence, renderFlowerSourceCards } from './flowerSourceCards';
import type { FlowerCitationSource, FlowerMessageTextSource, FlowerSurfaceAdapter } from '../../contracts/flowerSurfaceContracts';
import { FlowerContextMenu } from '../../FlowerContextMenu';
import {
  decorateFlowerMarkdownCodeBlocks,
  flowerMarkdownCodeTextForCopyButton,
} from './codeBlockCopy';
import { markdownMediaEnUS } from './mediaCopy';

export interface FlowerMarkdownBlockProps {
  trackParagraph?: (paragraph: HTMLElement) => void;
  content: string;
  userLineBreaks?: boolean;
  /** In read-only reports, keep file paths inert and turn images into links. */
  webLinksOnly?: boolean;
  diagramLabels?: DiagramLabels;
  textSource?: FlowerMessageTextSource;
  footer?: JSX.Element;
  sources?: readonly FlowerCitationSource[];
  citationLabels?: Readonly<{ sources: string; unavailable: string }>;
  streaming?: boolean;
  /** Keep media references inert even while localized media labels are loading. */
  mediaEnabled?: boolean;
  codePreviews?: boolean;
  linkDirectory?: string;
  /** An embedding workspace may already own the application's live preview. */
  htmlPreviews?: boolean;
  copyCodeLabel: string;
  codeCopiedLabel: string;
  mediaLabels?: MarkdownMediaLabels;
  resolveSourceIcon?: FlowerSourceIconResolver;
  resolveMedia?: MarkdownMediaProps['resolve'];
  admitPictures?: (live: boolean) => PictureLayout;
  onOpenMediaLink?: MarkdownMediaProps['onOpenLink'];
  messageLink?: FlowerSurfaceAdapter['messageLink'];
  onOpenMediaLinkError?: (error: unknown) => void;
  class?: string;
}

// Floe owns loading, cancellation, decode and retry. Scoped file rejections
// carry host actions that are valid only for the resolver that issued them.
const FlowerFileMedia: Component<MarkdownMediaProps> = props => {
  const request = createMemo(() => {
    const resolve = props.resolve;
    const [failure, setFailure] = createSignal<MarkdownPreviewUnavailable>();
    const read: MarkdownMediaProps['resolve'] = resolve && (async (source, signal) => {
      try {
        return await resolve(source, signal);
      } catch (error) {
        if (!signal.aborted && error instanceof MarkdownPreviewUnavailable && (source.kind !== 'html' || error instanceof DeferredHTMLPreview)) setFailure(error);
        throw error;
      }
    });
    return { read, failure };
  });
  return <Show when={request().failure()} keyed fallback={<MarkdownMedia {...props} resolve={request().read} />}>
    {failure => (
      <span class={cn('chat-media', props.class)} data-media-kind={props.source.kind} data-media-layout={props.layout} data-flower-file-error={failure instanceof DeferredHTMLPreview ? undefined : true} data-flower-deferred-html={failure instanceof DeferredHTMLPreview ? true : undefined}>
        <span class="chat-media-viewport">
          <span role="status" class="chat-media-placeholder flex-wrap content-center text-center">
            <Show when={failure instanceof DeferredHTMLPreview && failure} fallback={<span>{failure.message}</span>}>{deferred => <>
              <span class="text-xs tabular-nums">{props.labels.html} · {previewSize(deferred().size)}</span>
              <Button size="sm" variant="primary" onClick={() => deferred().open()}>{failure.message}</Button>
            </>}</Show>
            <Show when={failure.reveal} keyed>{action => <Button size="sm" variant="ghost" onClick={action.onSelect}>{action.label}</Button>}</Show>
          </span>
        </span>
        <span class="chat-media-header"><span class="chat-media-title">{props.source.title || props.labels[props.source.kind]}</span></span>
      </span>
    )}
  </Show>;
};

export const FlowerMarkdownBlock: Component<FlowerMarkdownBlockProps> = (props) => {
  const owner = getOwner();
  const fileIcons = createFlowerFileLinkIcons();
  onCleanup(fileIcons.dispose);
  const marked = createMarkdownParser({
    gfm: true,
    breaks: props.userLineBreaks === true,
    pedantic: false,
  });
  marked.use({ renderer: createFlowerMarkdownRenderer({
    webLinksOnly: props.webLinksOnly,
    media: props.mediaEnabled === true,
    codePreviews: props.codePreviews,
    linkIconAttributes: flowerLinkIconAttributes,
    linkPrefix: fileIcons.prefix,
    get messageLink() { return props.messageLink; },
    get htmlPreviews() { return props.htmlPreviews; },
    diagrams: !!props.diagramLabels,
    sourceFence: token => {
      if (!props.citationLabels) return null;
      const sources = parseFlowerSourceFence(token);
      return sources ? renderFlowerSourceCards(sources, props.citationLabels) : null;
    },
  }) });

  const [copiedButton, setCopiedButton] = createSignal<HTMLButtonElement | null>(null);
  const citations = createIncrementalCitations(marked, {
    sources: () => props.sources ?? [], unavailable: () => props.citationLabels?.unavailable ?? '', streaming: () => props.streaming === true,
  });
  const [remainingSourcesHTML, setRemainingSourcesHTML] = createSignal('');
  const [linkMenu, setLinkMenu] = createSignal<{ button: HTMLButtonElement; x: number; y: number }>();
  let contentRef!: HTMLDivElement;
  let sourcesRef!: HTMLDivElement;
  let rootRef: HTMLDivElement | undefined;
  let copiedResetTimer: number | undefined;
  let activeLinkController: AbortController | undefined;
  const iconCleanups = new WeakMap<HTMLButtonElement, () => void>();
  const mountedButtons = new Set<HTMLButtonElement>();
  const resolvedMediaLabels = () => props.mediaLabels ?? markdownMediaEnUS;

  onCleanup(() => {
    if (copiedResetTimer !== undefined) {
      window.clearTimeout(copiedResetTimer);
    }
    activeLinkController?.abort();
    for (const button of Array.from(mountedButtons)) {
      iconCleanups.get(button)?.();
    }
    mountedButtons.clear();
  });

  const resetCopiedButton = () => {
    const button = copiedButton();
    if (!button) return;
    button.dataset.copied = 'false';
    const label = props.copyCodeLabel;
    button.setAttribute('aria-label', label);
    button.setAttribute('title', label);
    setCopiedButton(null);
  };

  const mountCopyIcons = (button: HTMLButtonElement) => {
    if (iconCleanups.has(button)) return;
    const cleanup = render(() => (
      <>
        <Copy class="flower-chat-md-copy-svg flower-chat-md-copy-svg-idle h-3.5 w-3.5" />
        <Check class="flower-chat-md-copy-svg flower-chat-md-copy-svg-copied h-3.5 w-3.5" />
      </>
    ), button);
    iconCleanups.set(button, cleanup);
    mountedButtons.add(button);
  };

  const copyLabels = () => {
    return {
      copy: props.copyCodeLabel,
      copied: props.codeCopiedLabel,
    };
  };

  const linkButton = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLButtonElement>('button[data-flower-message-link]') : null;
  const openMessageLink = (button: HTMLButtonElement) => {
    const href = button.dataset.flowerMessageLink;
    if (!href || !rootRef?.contains(button) || !props.messageLink?.matches(href) || button.ariaBusy === 'true') return;
    button.ariaBusy = 'true';
    void props.messageLink.open(href).catch(error => props.onOpenMediaLinkError?.(error)).finally(() => button.removeAttribute('aria-busy'));
  };
  const showLinkMenu = (event: MouseEvent | KeyboardEvent) => {
    const button = linkButton(event.target);
    if (!button || !props.messageLink || button.closest('[data-flower-transcript-menu]')) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = button.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0);
    setLinkMenu({ button, x: pointer ? event.clientX : bounds.left, y: pointer ? event.clientY : bounds.bottom });
  };
  const closeLinkMenu = (restore = true) => {
    if (restore) linkMenu()?.button.focus({ preventScroll: true });
    setLinkMenu(undefined);
  };
  const handleClick = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const service = linkButton(target);
    if (service) { event.preventDefault(); event.stopPropagation(); openMessageLink(service); return; }
    const toggle = target.closest<HTMLButtonElement>('button.flower-chat-source-toggle');
    if (toggle && rootRef?.contains(toggle)) {
      const list = toggle.closest('.flower-chat-source-list')?.querySelector<HTMLOListElement>('.flower-chat-source-grid');
      if (list) { list.hidden = !list.hidden; toggle.setAttribute('aria-expanded', String(!list.hidden)); }
      return;
    }
    const button = target.closest('button.flower-chat-md-code-copy');
    if (button instanceof HTMLButtonElement && rootRef?.contains(button)) {
      const code = flowerMarkdownCodeTextForCopyButton(button);
      if (code) {
        event.preventDefault();
        event.stopPropagation();

        void writeTextToClipboard(code).then(() => {
          if (copiedResetTimer !== undefined) {
            window.clearTimeout(copiedResetTimer);
          }
          if (copiedButton() && copiedButton() !== button) {
            resetCopiedButton();
          }
          button.dataset.copied = 'true';
          button.setAttribute('aria-label', props.codeCopiedLabel);
          button.setAttribute('title', props.codeCopiedLabel);
          setCopiedButton(button);
          copiedResetTimer = window.setTimeout(resetCopiedButton, 1600);
        });
        return;
      }
    }

    const link = target.closest<HTMLAnchorElement>('a.flower-chat-md-link');
    const openMediaLink = props.onOpenMediaLink;
    if (!link || !rootRef?.contains(link) || props.mediaEnabled !== true || !openMediaLink) return;
    const href = link.getAttribute('href')?.trim() ?? '';
    // External URLs and fragment links retain native browser behavior. Local
    // paths are host-authorized so reports and other files open in the
    // existing file-preview floating window instead of navigating the shell.
    if (!href || href.startsWith('#') || href.startsWith('//') || href.startsWith('\\') || /^[a-z][a-z0-9+.-]*:/i.test(href)) return;
    event.preventDefault();
    event.stopPropagation();
    activeLinkController?.abort();
    const controller = new AbortController();
    activeLinkController = controller;
    // The link originates in this message, like inline document content.
    // Using its destination as the source would resolve relative segments twice.
    const source = { kind: 'html' as const, html: '', title: link.textContent?.trim() ?? '' };
    void Promise.resolve()
      .then(() => openMediaLink(source, href, controller.signal))
      .catch(error => {
        if (!controller.signal.aborted) props.onOpenMediaLinkError?.(error);
      })
      .finally(() => {
        if (activeLinkController === controller) activeLinkController = undefined;
      });
  };

  let pictures: PictureLayout | undefined;
  let firstPictureLive: boolean | undefined;
  const decorateRegion = (element: HTMLElement, token: import('marked').Token, live: boolean) => createRoot(dispose => {
    const cleanups: (() => void)[] = [];
    const finishers: (() => void)[] = [];
    let updatePreview: ((next: import('marked').Token, streaming: boolean) => boolean) | undefined;
    for (const node of element.querySelectorAll<HTMLElement>('[data-flower-diagram-source]')) {
      const source = node.dataset.flowerDiagramSource ?? '';
      cleanups.push(render(() => <Diagram source={source} labels={props.diagramLabels!} onCopy={writeTextToClipboard} />, node, undefined, { owner }));
    }
    for (const node of element.querySelectorAll<HTMLElement>('[data-flower-svg-code-preview]')) {
      const source = readFlowerSVGCodePreviewSource(node);
      if (source === undefined) continue;
      cleanups.push(render(() => <FlowerSVGCodePreview source={source} labels={resolvedMediaLabels} />, node, undefined, { owner }));
    }
    const buttons = decorateFlowerMarkdownCodeBlocks(element, copyLabels(), mountCopyIcons);
    for (const node of element.querySelectorAll<HTMLElement>('.flower-chat-source-list')) cleanups.push(enhanceFlowerSourceIcons(node, props.resolveSourceIcon));
    for (const code of element.querySelectorAll<HTMLElement>('pre.flower-chat-md-code-block > code')) {
      const enhance = () => cleanups.push(enhanceCodeBlock(code, code.dataset.flowerCodeLanguage ?? ''));
      if (!live || token.type === 'code' && isClosedFence(token.raw)) enhance();
      else finishers.push(enhance);
    }
    const mountMedia = (node: HTMLElement, source: () => MarkdownMediaProps['source'], state?: () => MarkdownMediaProps['htmlState']) =>
      render(() => {
        const Media = flowerMarkdownFilePath(source().src ?? '', '/') ? FlowerFileMedia : MarkdownMedia;
        return <Media class={source().kind === 'image' ? 'flower-inline-picture' : undefined} layout="reading-column" loadTimeoutMs={15_000}
          source={source()} htmlState={state?.()} labels={resolvedMediaLabels()} resolve={props.resolveMedia} onOpenLink={props.onOpenMediaLink} />;
      }, node, undefined, { owner });
    for (const node of element.querySelectorAll<HTMLElement>('[data-floe-markdown-media]')) {
      const source = readMarkdownMediaPlaceholder(node);
      if (!source) continue;
      if (source.kind === 'image' && source.src) {
        if (firstPictureLive === undefined) {
          pictures = props.admitPictures?.(live);
          firstPictureLive = live || pictures?.live === true;
        }
        const size = pictures?.size(source.src);
        node.dataset.flowerPicture = size ? 'sized' : flowerMarkdownFilePath(source.src, '/') ? 'local' : '';
        if (size) {
          node.style.setProperty('--flower-picture-width', `${size.width}px`);
          node.style.setProperty('--flower-picture-height', `${size.height}px`);
          node.style.setProperty('--flower-picture-ratio', String(size.width / size.height));
        }
      }
      const htmlPreviewToken = isFlowerHTMLPreviewFence(token) ? token : undefined;
      const state = htmlPreviewToken && !isClosedFence(htmlPreviewToken.raw)
        ? live ? 'generating' as const : 'incomplete' as const : undefined;
      const [mediaSource, setMediaSource] = createSignal(source);
      const [mediaState, setMediaState] = createSignal(state);
      if (htmlPreviewToken) {
        let current = htmlPreviewToken;
        updatePreview = (next, streaming) => {
          if (!isFlowerHTMLPreviewFence(next)) return false;
          current = next;
          batch(() => {
            setMediaSource({ ...source, html: next.text });
            setMediaState(isClosedFence(next.raw) ? undefined : streaming ? 'generating' : 'incomplete');
          });
          return true;
        };
        finishers.push(() => updatePreview?.(current, false));
      }
      cleanups.push(mountMedia(node, mediaSource, mediaState));
    }
    if (live && token.type === 'paragraph' && element.firstElementChild instanceof HTMLParagraphElement
      && token.tokens?.length === 1 && token.tokens[0].type === 'text') props.trackParagraph?.(element.firstElementChild);
    let syncParagraph: ((streaming: boolean) => void) | undefined;
    if (token.type === 'paragraph' && props.mediaEnabled) {
      let releasePreview: (() => void) | undefined;
      syncParagraph = streaming => {
        releasePreview?.(); releasePreview = undefined;
        const paragraph = element.firstElementChild;
        const inline = paragraph?.firstElementChild;
        const link = inline?.firstElementChild;
        if (streaming || paragraph?.tagName !== 'P' || paragraph.childNodes.length !== 1 || inline?.childNodes.length !== 1 || !link?.matches('a.flower-chat-md-link')) return;
        const src = safeMarkdownMediaURL(link.getAttribute('href') ?? '');
        const kind = src && markdownMediaKind(src);
        if (!src || !kind || kind === 'html') return;
        const source = { src, kind, title: link.textContent ?? '' };
        const node = document.createElement('div');
        element.append(node);
        const dispose = mountMedia(node, () => source);
        releasePreview = () => { dispose(); node.remove(); };
      };
      syncParagraph(live);
      if (live) finishers.push(() => syncParagraph?.(false));
      cleanups.push(() => releasePreview?.());
    }
    onCleanup(() => {
      for (const cleanup of cleanups) cleanup();
      for (const button of buttons) { iconCleanups.get(button)?.(); iconCleanups.delete(button); mountedButtons.delete(button); }
    });
    return { dispose, syncParagraph, update: (next: import('marked').Token, streaming: boolean) => updatePreview?.(next, streaming) ?? false,
      finish: () => { for (const finish of finishers.splice(0)) finish(); } };
  });
  const isClosedFence = isClosedMarkdownFence;
  let dom: ReturnType<typeof createIncrementalMarkdownDOM> | undefined;
  let model: ReturnType<typeof createMarkdownRenderModel> | undefined;
  let priorRenderingKey: string | undefined;
  let priorStreaming = false;
  let priorMediaEnabled = false;
  let priorCodePreviews = false;
  let priorHTMLPreviews = true;
  const renderingMetadata = createMemo(() => {
    const key = JSON.stringify([props.sources, props.citationLabels?.sources, props.citationLabels?.unavailable, props.mediaEnabled, props.codePreviews, props.htmlPreviews]);
    citations.sources();
    return key;
  });
  createEffect(() => {
    const streaming = props.streaming === true;
    const mediaEnabled = props.mediaEnabled === true;
    const codePreviews = props.codePreviews ?? mediaEnabled;
    const htmlPreviews = props.htmlPreviews !== false;
    const textSource = props.textSource;
    const key = renderingMetadata();
    // Content is read only for a new record, snapshot replacement, or explicit
    // metadata boundary; source revision carries ordinary growth.
    void textSource?.revision;
    const fallback = textSource ? undefined : props.content;
    untrack(() => {
      dom ??= createIncrementalMarkdownDOM(marked, contentRef, decorateRegion, citations.locate, token => token.type === 'code' && 'text' in token && props.citationLabels && parseFlowerSourceFence(token as { text: string; lang?: string; raw?: string }) ? sourcesRef : contentRef, citations.forget);
      model ??= createMarkdownRenderModel(marked, (update, live, reset) => {
        const first = firstPictureLive === undefined;
        dom!.apply(update, live, reset);
        if (!live && firstPictureLive === false && (first || reset)) groupPictureParagraphs(contentRef);
      }, {
        reset: citations.reset, append: citations.index.append,
      });
      model.update(() => fallback ?? props.content, streaming, textSource, key);
      if (priorRenderingKey !== undefined && (priorRenderingKey !== key || priorStreaming && !streaming)) {
        dom.refresh((token, element) => {
          let citation = false;
          marked.walkTokens([token], child => { if (child.type === 'flowerCitation') citation = true; });
          return citation || priorRenderingKey !== key && Boolean(element.querySelector('.flower-chat-source-list'))
            || priorMediaEnabled !== mediaEnabled && Boolean(element.querySelector('[data-floe-markdown-media]'))
            || priorCodePreviews !== codePreviews && token.type === 'code'
              && (isFlowerHTMLPreviewFence(token) || token.lang?.trim().toLowerCase().split(/\s+/, 1)[0] === 'svg')
            || priorHTMLPreviews !== htmlPreviews && (isFlowerHTMLPreviewFence(token)
              || Array.from(element.querySelectorAll('[data-floe-markdown-media]')).some(node => readMarkdownMediaPlaceholder(node)?.kind === 'html')
              || Array.from(element.querySelectorAll('a.flower-chat-md-link')).some(node => markdownMediaKind(node.getAttribute('href') ?? '') === 'html'));
        }, streaming);
      }
      priorRenderingKey = key;
      priorStreaming = streaming;
      priorMediaEnabled = mediaEnabled;
      priorCodePreviews = codePreviews;
      priorHTMLPreviews = htmlPreviews;
      setRemainingSourcesHTML(!streaming && props.citationLabels ? renderFlowerSourceCards(citations.remaining(), props.citationLabels) : '');
    });
  });
  onCleanup(() => dom?.dispose());
  const RemainingSources: Component = () => {
    let element!: HTMLDivElement;
    createEffect(() => {
      const html = remainingSourcesHTML();
      element.innerHTML = html;
      const cleanups = [...element.querySelectorAll<HTMLElement>('.flower-chat-source-list')].map(node => enhanceFlowerSourceIcons(node, props.resolveSourceIcon));
      onCleanup(() => cleanups.forEach(cleanup => cleanup()));
    });
    return <div ref={element} />;
  };

  const bindRoot = (node: HTMLDivElement) => {
    rootRef = node;
    const markLoaded = (event: Event) => {
      const media = event.target;
      if (media instanceof HTMLElement && media.matches('img.chat-media-image, video.chat-media-video')) media.dataset.flowerMediaLoaded = '';
      if (pictures && media instanceof HTMLImageElement && media.matches('img.chat-media-image')) {
        const node = media.closest('[data-flower-picture]');
        const source = node && readMarkdownMediaPlaceholder(node)?.src;
        if (source) pictures.decoded(source, media);
      }
    };
    node.addEventListener('load', markLoaded, true);
    node.addEventListener('loadeddata', markLoaded, true);
    onCleanup(() => {
      node.removeEventListener('load', markLoaded, true);
      node.removeEventListener('loadeddata', markLoaded, true);
    });
  };

  return (
    <div ref={bindRoot} data-flower-link-directory={props.linkDirectory} class={cn('flower-chat-md-block', props.class)} onClick={handleClick}
      onAuxClick={event => { if (event.button === 1 && linkButton(event.target)) handleClick(event); }} onContextMenu={showLinkMenu}
      onKeyDown={event => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) showLinkMenu(event); }}>
      <Show when={linkMenu()}>{menu => <FlowerContextMenu x={menu().x} y={menu().y} label={props.messageLink!.openLabel} resolveRestore={() => menu().button} onClose={closeLinkMenu}>
        <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => { const button = menu().button; closeLinkMenu(); openMessageLink(button); }}><ExternalLink class="h-3.5 w-3.5" aria-hidden="true" />{props.messageLink!.openLabel}</button>
        <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => { const href = menu().button.dataset.flowerMessageLink!; closeLinkMenu(); void writeTextToClipboard(href).catch(error => props.onOpenMediaLinkError?.(error)); }}><Copy class="h-3.5 w-3.5" aria-hidden="true" />{props.messageLink!.copyLabel}</button>
      </FlowerContextMenu>}</Show>
      <svg class="flower-chat-file-icon-definitions" aria-hidden="true" width="0" height="0">{fileIcons.definitions}</svg>
      <div ref={contentRef} class="flower-chat-md-content" />
      {props.footer}
      <div ref={sourcesRef} class="flower-chat-md-authored-sources" />
      <Show when={remainingSourcesHTML()}><RemainingSources /></Show>
    </div>
  );
};
