const visualElements = new Set(('div span main section aside article nav header footer h1 h2 h3 h4 h5 h6 p label button input textarea '
  + 'a ul ol li dl dt dd strong em b i u s small sub sup code pre blockquote br hr time details summary '
  + 'table thead tbody tfoot tr th td figure figcaption img canvas svg g path circle ellipse rect line polyline polygon text tspan defs '
  + 'linearGradient radialGradient stop clipPath mask pattern math mrow mi mn mo mtext mfrac msqrt msub msup msubsup').split(' '));

export function mountFlowerPageBackdrop(host: HTMLElement, page: HTMLElement): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.dataset.flowerPageBackdrop = '';
  backdrop.inert = true;
  backdrop.setAttribute('aria-hidden', 'true');
  const shadow = backdrop.attachShadow({ mode: 'open' });
  for (const sheet of document.styleSheets) {
    const source = sheet.ownerNode;
    if (!sheet.disabled && (source instanceof HTMLStyleElement || source instanceof HTMLLinkElement)) shadow.append(source.cloneNode(true));
  }
  shadow.adoptedStyleSheets = document.adoptedStyleSheets;
  const surface = document.createElement('div');
  surface.className = document.documentElement.className;
  surface.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;pointer-events:none';
  shadow.append(surface);

  const bounds = host.getBoundingClientRect();
  const scrollers: Array<() => void> = [];
  const template = document.createElement('template');
  const inertDocument = template.content.ownerDocument;
  const copyVisible = (source: Element): Element | undefined => {
    if (!visualElements.has(source.localName) || source.matches('[hidden],[is],input[type="image"],input[type="file"],input[type="password"]')) return;
    if (source.matches('[data-flower-message-id], [data-flower-thread-card], [data-flower-turn-id]')) {
      const rect = source.getBoundingClientRect();
      if (!rect.height) return;
      if (rect.bottom < bounds.top || rect.top > bounds.bottom) {
        const space = inertDocument.createElement('div');
        space.style.cssText = `height:${rect.height}px;flex-shrink:0`;
        return space;
      }
    }
    if (source instanceof HTMLImageElement || source instanceof HTMLCanvasElement) {
      const rect = source.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.bottom < bounds.top || rect.top > bounds.bottom) return;
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(rect.width); canvas.height = Math.ceil(rect.height);
      canvas.className = source.className;
      canvas.style.cssText = source.style.cssText;
      if (source instanceof HTMLCanvasElement ? source.width && source.height : source.complete && source.naturalWidth) canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
      return canvas;
    }
    const copy = inertDocument.importNode(source, false);
    for (const name of copy.getAttributeNames()) {
      if (/^on/i.test(name) || ['src', 'srcset', 'href', 'xlink:href', 'autofocus', 'is', 'action', 'formaction', 'name'].includes(name)) copy.removeAttribute(name);
    }
    for (const child of source.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) copy.append(child.cloneNode());
      else if (child instanceof Element) { const node = copyVisible(child); if (node) copy.append(node); }
    }
    if (copy instanceof HTMLTextAreaElement && source instanceof HTMLTextAreaElement) copy.value = source.value;
    if (source.scrollTop || source.scrollLeft) {
      const { scrollTop, scrollLeft } = source;
      scrollers.push(() => { copy.scrollTop = scrollTop; copy.scrollLeft = scrollLeft; });
    }
    return copy;
  };
  const content = copyVisible(page);
  if (content) surface.append(content);
  host.append(backdrop);
  const restoreScroll = () => { for (const restore of scrollers) restore(); };
  restoreScroll();
  for (const sheet of shadow.querySelectorAll('link[rel="stylesheet"]')) sheet.addEventListener('load', restoreScroll, { once: true });
  return backdrop;
}
