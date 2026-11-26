import manifest from '../../../../../assets/flower_source_icons.json';
import { escapeFlowerMarkdownHtml } from './markedConfig';
import { parseFlowerWebsiteURL } from './flowerWebsiteURL';

// Vite emits the audited assets into both carriers; no public CDN is used.
const assets = import.meta.glob<string>('../../assets/source-icons/*.svg', { eager: true, query: '?url&no-inline', import: 'default' });
const iconsByDomain = new Map<string, { src: string; monochrome: boolean }>();
for (const { domains, file, monochrome } of manifest.assets) {
  const icon = { src: assets['../../assets/source-icons/' + file], monochrome };
  for (const domain of domains) iconsByDomain.set(domain, icon);
}
export type FlowerSourceIcon = Readonly<{ data_url?: string; expires_at: string }>;
export type FlowerSourceIconResolver = (origin: string) => Promise<FlowerSourceIcon>;

export function bundledFlowerSourceIcon(hostname: string) {
  let host = hostname.toLowerCase().replace(/\.$/, '');
  while (host.includes('.')) {
    const icon = iconsByDomain.get(host);
    if (icon) return icon;
    host = host.slice(host.indexOf('.') + 1);
  }
  return undefined;
}

export function flowerLinkIconAttributes(href: string): string {
  const url = parseFlowerWebsiteURL(href);
  const icon = url && bundledFlowerSourceIcon(url.hostname);
  if (!icon) return '';
  return ` data-flower-link-icon="${icon.monochrome ? 'mono' : 'color'}" style="--flower-link-icon:url(&quot;${escapeFlowerMarkdownHtml(icon.src)}&quot;)"`;
}

export function flowerSourceIconPlaceholder(url: URL): string {
  const host = url.hostname.replace(/^www\./, '');
  const letter = /^[a-z0-9]/i.exec(host)?.[0].toUpperCase() ?? '↗';
  return `<span class="flower-chat-source-icon" data-flower-source-origin="${escapeFlowerMarkdownHtml(url.origin)}" aria-hidden="true"><span>${letter}</span></span>`;
}

// Each adapter owns a bounded presentation cache, separate from agent execution.
export function createFlowerSourceIconResolver(request: (origin: string) => Promise<FlowerSourceIcon>): FlowerSourceIconResolver {
  const cache = new Map<string, FlowerSourceIcon>();
  const pending = new Map<string, Promise<FlowerSourceIcon>>();
  const queue: Array<() => void> = [];
  let active = 0;
  const unavailable = () => ({ expires_at: new Date(Date.now() + 60_000).toISOString() });
  const pump = () => { while (active < 4 && queue.length) queue.shift()!(); };
  return origin => {
    const cached = cache.get(origin);
    if (cached && Date.parse(cached.expires_at) > Date.now()) return Promise.resolve(cached);
    const existing = pending.get(origin);
    if (existing) return existing;
    if (pending.size >= 64) return Promise.resolve(unavailable());
    const result = new Promise<FlowerSourceIcon>(resolve => {
      queue.push(() => {
        active++;
        void Promise.resolve().then(() => request(origin)).catch(unavailable).then(icon => {
          if (cache.size >= 256) cache.delete(cache.keys().next().value!);
          cache.set(origin, icon);
          pending.delete(origin);
          active--;
          resolve(icon);
          pump();
        });
      });
    });
    pending.set(origin, result);
    pump();
    return result;
  };
}

// Nodes survive fold changes; late completions cannot update disposed regions.
export function enhanceFlowerSourceIcons(root: HTMLElement, resolve?: FlowerSourceIconResolver): () => void {
  let disposed = false;
  const images: HTMLImageElement[] = [];
  for (const node of root.querySelectorAll<HTMLElement>('[data-flower-source-origin]')) {
    if (node.dataset.flowerIconStarted) continue;
    node.dataset.flowerIconStarted = 'true';
    const url = new URL(node.dataset.flowerSourceOrigin!);
    const apply = (src?: string) => {
      if (!src || disposed || !root.contains(node)) return;
      const img = new Image();
      images.push(img);
      img.alt = '';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        if (disposed || !root.contains(node)) return;
        if (node.dataset.monochrome) {
          const mark = document.createElement('span');
          mark.className = 'flower-chat-source-brand';
          mark.style.maskImage = 'url("' + src + '")';
          node.replaceChildren(mark);
        } else node.replaceChildren(img);
        node.dataset.loaded = 'true';
      };
      img.onerror = () => { /* The generated icon stays visible. */ };
      img.src = src;
    };
    const bundled = bundledFlowerSourceIcon(url.hostname);
    if (bundled) {
      if (bundled.monochrome) node.dataset.monochrome = 'true';
      apply(bundled.src);
    } else if (resolve) void Promise.resolve().then(() => resolve(url.origin)).then(icon => {
      // Runtime supplies verified bytes, never a remote image URL.
      if (icon.data_url && /^data:image\/(?:png|jpeg|gif|x-icon|svg\+xml);base64,[a-z0-9+/=]+$/i.test(icon.data_url)) apply(icon.data_url);
    }).catch(() => undefined);
  }
  return () => { disposed = true; for (const image of images) { image.onload = null; image.onerror = null; } };
}
