import { FileItemIcon, resolveFileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import { createUniqueId } from 'solid-js';
import { render } from 'solid-js/web';

function localPath(href: string): string | undefined {
  if (/^(?:[#?]|\/\/|[a-z][a-z\d+.-]*:)|[\\\p{Cc}]/iu.test(href)) return undefined;
  const path = href.split(/[?#]/, 1)[0];
  try { return decodeURIComponent(path); } catch { return undefined; }
}

export function createFlowerFileLinkIcons() {
  const namespace = 'flower-file-' + createUniqueId();
  const symbols = new Map<ReturnType<typeof resolveFileItemIcon>, string>();
  const release: Array<() => void> = [];
  const definitions = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  return {
    definitions,
    prefix(href: string): string {
      const path = localPath(href);
      if (!path) return '';
      const folder = path.endsWith('/');
      const name = path.replace(/\/+$/, '').split('/').pop()?.replace(/:\d+(?::\d+)?$/, '');
      if (!name || name === '.' || name === '..') return '';
      const item = { name, type: folder ? 'folder' as const : 'file' as const };
      const artwork = resolveFileItemIcon(item);
      let id = symbols.get(artwork);
      if (!id) {
        id = `${namespace}-${symbols.size}`;
        const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
        symbol.id = id;
        symbol.setAttribute('viewBox', '0 0 16 16');
        definitions.append(symbol);
        release.push(render(() => <FileItemIcon item={item} size={16} />, symbol));
        symbols.set(artwork, id);
      }
      return `<svg aria-hidden="true" focusable="false" viewBox="0 0 16 16"><use href="#${id}"></use></svg>`;
    },
    dispose() { for (const dispose of release) dispose(); },
  };
}
