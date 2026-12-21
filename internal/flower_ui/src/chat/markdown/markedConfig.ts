import { isClosedMarkdownFence } from '@floegence/floe-webapp-core/markdown';
import { Renderer, type RendererObject, type Token, type Tokens } from 'marked';
import type { FlowerSurfaceAdapter } from '../../contracts/flowerSurfaceContracts';
import { parseFlowerWebsiteURL } from './flowerWebsiteURL';
import { markdownMediaKind, markdownMediaPlaceholder } from '@floegence/floe-webapp-core/chat-media';

type MarkdownInlineToken = Token & {
  href?: string;
  raw?: string;
  text?: string;
  title?: string | null;
  tokens?: Token[];
};

type MarkdownLinkToken = {
  href: string;
  title?: string | null;
  text: string;
  tokens?: Token[];
};

export function escapeFlowerMarkdownHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeLanguageClass(lang?: string): string {
  const value = String(lang ?? '').trim();
  if (!value) return 'language-text';
  const safe = value.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return safe ? `language-${safe}` : 'language-text';
}

export function safeFlowerMarkdownHref(rawHref: string): string | null {
  const href = String(rawHref ?? '').trim();
  if (!href) return null;
  if (/^(https?:|mailto:)/i.test(href)) return href;
  if (href.startsWith('#') || href.startsWith('/') || (
    !href.startsWith('//')
    && !href.startsWith('\\')
    && !/^[a-z][a-z0-9+.-]*:/i.test(href)
  )) return href;
  return null;
}

function renderInlineTokens(tokens: readonly Token[] | undefined, fallbackText: string): string {
  if (!tokens?.length) return escapeFlowerMarkdownHtml(fallbackText);

  return tokens.map((entry) => {
    const token = entry as MarkdownInlineToken;
    const text = String(token.text ?? '');
    switch (token.type) {
      case 'codespan':
        return `<code class="flower-chat-md-inline-code">${escapeFlowerMarkdownHtml(text)}</code>`;
      case 'strong':
        return `<strong>${renderInlineTokens(token.tokens, text)}</strong>`;
      case 'em':
        return `<em>${renderInlineTokens(token.tokens, text)}</em>`;
      case 'del':
        return `<del>${renderInlineTokens(token.tokens, text)}</del>`;
      case 'br':
        return '<br>';
      case 'link':
        return renderLink({
          href: String(token.href ?? ''),
          title: token.title,
          text,
          tokens: token.tokens,
        });
      case 'escape':
      case 'text':
        return escapeFlowerMarkdownHtml(text);
      case 'html':
        return escapeFlowerMarkdownHtml(text || String(token.raw ?? ''));
      default:
        return escapeFlowerMarkdownHtml(text || String(token.raw ?? ''));
    }
  }).join('');
}

type LinkDecoration = { linkIconAttributes?: (href: string) => string; linkPrefix?: (href: string) => string };

function fileIconSlot(content: string): string {
  return `<span class="flower-chat-file-link-icon" aria-hidden="true">${content}</span>`;
}

function renderLink(token: MarkdownLinkToken, decoration?: LinkDecoration): string {
  const safeHref = safeFlowerMarkdownHref(token.href);
  const label = renderInlineTokens(token.tokens, token.text);
  if (!safeHref) return label;
  const titleAttr = token.title ? ` title="${escapeFlowerMarkdownHtml(token.title)}"` : '';
  const externalAttrs = /^(https?:|mailto:)/i.test(safeHref) ? ' target="_blank" rel="noopener noreferrer"' : '';
  const icon = decoration?.linkPrefix?.(safeHref);
  return `<a href="${escapeFlowerMarkdownHtml(safeHref)}" class="flower-chat-md-link"${externalAttrs}${titleAttr}${decoration?.linkIconAttributes?.(safeHref) ?? ''}>${icon ? fileIconSlot(icon) : ''}${label}</a>`;
}

function reportLink(token: MarkdownLinkToken) {
  if (!parseFlowerWebsiteURL(token.href)) return renderInlineTokens(token.tokens, token.text);
  return renderLink({ ...token, text: token.text || token.href });
}

function safeMediaReference(href: string): boolean {
  return ![...href].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 || char === '\\') && !href.startsWith('//')
    && (!/^[a-z][a-z0-9+.-]*:/i.test(href) || /^(https?:\/\/|computer:\/\/)/i.test(href));
}

function isExternalHTMLPage(href: string): boolean {
  return markdownMediaKind(href) === 'html' && /^https?:/i.test(href.trim());
}

export function isFlowerHTMLPreviewFence(token: Token): token is Tokens.Code {
  if (token.type !== 'code') return false;
  const language = token.lang?.trim().toLowerCase();
  return language === 'html' || language === 'html preview';
}

function isFlowerSVGCodeFence(token: Token): token is Tokens.Code {
  return token.type === 'code' && token.lang?.trim().toLowerCase().split(/\s+/, 1)[0] === 'svg';
}

export function readFlowerSVGCodePreviewSource(element: Element): string | undefined {
  try {
    const encoded = element.getAttribute('data-flower-svg-code-preview');
    return encoded === null ? undefined : decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

export function createFlowerMarkdownRenderer(options: LinkDecoration & { webLinksOnly?: boolean; diagrams?: boolean; media?: boolean; codePreviews?: boolean; htmlPreviews?: boolean; messageLink?: FlowerSurfaceAdapter['messageLink']; sourceFence?: (token: Tokens.Code) => string | null } = {}): RendererObject<string, string> {
  // Tables retain navigable file references; their rich previews use the full
  // Markdown region below the table rather than inheriting a cell's width.
  let tableMedia: Map<string, string> | undefined;
  let standaloneCellLink: Token | undefined;
  const media = (source: Parameters<typeof markdownMediaPlaceholder>[0], token: MarkdownLinkToken) => {
    const placeholder = markdownMediaPlaceholder(source);
    if (!tableMedia) return placeholder;
    tableMedia.set(`${source.kind}:${source.src}`, placeholder);
    return renderLink(token, options).replace('<a ', '<a data-flower-table-preview="" ');
  };
  return {
    table(token: Tokens.Table) {
      const previous = tableMedia;
      const previews = new Map<string, string>();
      tableMedia = previews;
      try {
        const table = Renderer.prototype.table.call(this, token);
        const columns = token.header.length;
        const widths = token.header.map(cell => Math.min(16, Math.max(6, Array.from(cell.text).length)));
        const weight = widths.reduce((total, value) => total + value, 0);
        const group = '<colgroup>' + widths.map(value => `<col style="width:${(100 * value / weight).toFixed(2)}%">`).join('') + '</colgroup>';
        return `<div class="flower-chat-md-table-scroll" style="--flower-table-columns:${columns}">${table.replace('<table>', '<table>' + group)}</div>\n` + (previews.size ? `<div class="flower-chat-md-table-previews">${[...previews.values()].join('')}</div>` : '');
      } finally { tableMedia = previous; }
    },
    tablecell(token: Tokens.TableCell) {
      standaloneCellLink = token.tokens.length === 1 ? token.tokens[0] : undefined;
      try { return Renderer.prototype.tablecell.call(this, token); }
      finally { standaloneCellLink = undefined; }
    },
    text(token: Tokens.Text | Tokens.Escape) {
      if ('pendingMarkdownLink' in token && token.pendingMarkdownLink && 'tokens' in token && token.tokens) return `<a class="flower-chat-md-link" data-flower-pending-link="">${options.linkPrefix ? fileIconSlot('') : ''}${this.parser.parseInline(token.tokens)}</a>`;
      if ('tokens' in token && token.tokens) return this.parser.parseInline(token.tokens);
      // Raw HTML is displayed as text, including Marked's raw-block text tokens.
      // Preserve already encoded entities in normal text, matching Marked.
      const text = escapeFlowerMarkdownHtml(token.text);
      return 'escaped' in token && token.escaped ? text : text.replace(/&amp;(#\d+;|#x[0-9a-f]+;|[a-z][a-z0-9]+;)/gi, '&$1');
    },
    html(token: { text?: string; raw?: string }) {
      return escapeFlowerMarkdownHtml(String(token.text ?? token.raw ?? ''));
    },
    link(token: MarkdownLinkToken) {
      if (options.webLinksOnly) return reportLink(token);
      const action = options.messageLink;
      if (action?.matches(token.href)) {
        return `<button type="button" role="link" class="flower-chat-md-link" data-flower-message-link="${escapeFlowerMarkdownHtml(token.href)}" title="${escapeFlowerMarkdownHtml(action.openLabel)}">${renderInlineTokens(token.tokens, token.text)}</button>`;
      }
      // Local SVG originals are file links. Only ![alt](file.svg) asks for
      // an inline diagram, even next to a PNG or in a table cell.
      if (!/^https?:/i.test(token.href) && /\.svg$/i.test(token.href.split(/[?#]/, 1)[0])) return renderLink(token, options);
      const kind = markdownMediaKind(token.href);
      // HTML previews are host-authorized local files. An external HTML page
      // stays a normal link because the isolated media preview cannot load it.
      if (options.media && kind && (standaloneCellLink === token || !/^https?:/i.test(token.href)) && (kind !== 'html' || options.htmlPreviews !== false) && !isExternalHTMLPage(token.href) && safeMediaReference(token.href)) {
        return media({ kind, src: token.href, title: token.text }, token);
      }
      return renderLink(token, options);
    },
    codespan(token: { text: string }) {
      return `<code class="flower-chat-md-inline-code">${escapeFlowerMarkdownHtml(token.text)}</code>`;
    },
    code(token: Tokens.Code) {
      const sources = options.sourceFence?.(token);
      if (sources) return sources;
      const codePreviews = options.codePreviews ?? options.media ?? false;
      if (codePreviews && options.htmlPreviews !== false && isFlowerHTMLPreviewFence(token)) {
        return markdownMediaPlaceholder({ kind: 'html', html: token.text, title: '' });
      }
      if (codePreviews && isFlowerSVGCodeFence(token) && isClosedMarkdownFence(token.raw)) {
        return `<span data-flower-svg-code-preview="${escapeFlowerMarkdownHtml(encodeURIComponent(token.text))}"></span>`;
      }
      if (options.diagrams && token.lang?.trim().toLowerCase() === 'mermaid' && isClosedMarkdownFence(token.raw)) {
        return '<div data-flower-diagram-source="' + escapeFlowerMarkdownHtml(token.text) + '"></div>';
      }
      const langClass = normalizeLanguageClass(token.lang);
      const language = String(token.lang ?? '').trim().split(/\s+/, 1)[0].toLowerCase();
      return `<pre class="flower-chat-md-code-block"><code class="${langClass}" data-flower-code-language="${escapeFlowerMarkdownHtml(language)}">${escapeFlowerMarkdownHtml(token.text)}</code></pre>`;
    },
    blockquote(token: Tokens.Blockquote) {
      return `<blockquote class="flower-chat-md-blockquote">${this.parser.parse(token.tokens)}</blockquote>`;
    },
    image(token: { href: string; title?: string | null; text: string }) {
      if (options.webLinksOnly) return reportLink(token);
      if (options.media && (isExternalHTMLPage(token.href) || options.htmlPreviews === false && markdownMediaKind(token.href) === 'html')) return renderLink(token, options);
      if (!options.media) {
        const href = safeFlowerMarkdownHref(token.href);
        const titleAttr = token.title ? ` title="${escapeFlowerMarkdownHtml(token.title)}"` : '';
        return href ? `<img src="${escapeFlowerMarkdownHtml(href)}" alt="${escapeFlowerMarkdownHtml(token.text)}" class="flower-chat-md-image"${titleAttr} />` : escapeFlowerMarkdownHtml(token.text);
      }
      if (!safeMediaReference(token.href)) return escapeFlowerMarkdownHtml(token.text);
      return media({ kind: markdownMediaKind(token.href) ?? 'image', src: token.href, title: token.text || token.title || '' }, token);
    },
  };
}
