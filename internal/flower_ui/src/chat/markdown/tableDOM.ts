import type { Tokens } from 'marked';
import { retainPendingLink } from './retainPendingLink';

export function createTableDOM(element: HTMLElement, render: (token: Tokens.Table) => string,
  mount: (container: HTMLElement, token: Tokens.Table) => () => void,
  added: (node: HTMLElement, prior?: HTMLElement) => void) {
  const template = document.createElement('template');
  const owners = new Map<string, { node: HTMLElement; dispose: () => void }>();
  const syncPreviews = (source: ParentNode, token: Tokens.Table) => {
    const previews = source.querySelector('.flower-chat-md-table-previews');
    let container = element.querySelector('.flower-chat-md-table-previews');
    const retained = new Set<string>();
    if (previews && !container) { container = previews.cloneNode(false) as Element; element.append(container); }
    let previous: Node | undefined;
    for (const child of Array.from(previews?.children ?? [])) {
      const key = child.getAttribute('data-floe-markdown-media');
      if (!key || !container) continue;
      retained.add(key);
      let owner = owners.get(key);
      if (!owner) {
        const node = document.createElement('div'); node.append(child.cloneNode(false));
        owner = { node, dispose: mount(node, token) }; owners.set(key, owner);
      }
      const next = previous ? previous.nextSibling : container.firstChild;
      if (owner.node !== next) container.insertBefore(owner.node, next);
      previous = owner.node;
    }
    for (const [key, owner] of owners) if (!retained.has(key)) { owner.dispose(); owner.node.remove(); owners.delete(key); }
    if (!retained.size) container?.remove();
  };
  let table: HTMLTableElement | undefined;
  return {
    update(token: Tokens.Table, from = 0, rows = token.rows) {
      const partial = rows !== token.rows;
      template.innerHTML = render(partial ? { ...token, rows } : token);
      const next = template.content.querySelector('table')!;
      if (!table) {
        template.content.querySelector('.flower-chat-md-table-previews')?.remove();
        element.replaceChildren(template.content.cloneNode(true)); table = element.querySelector('table')!;
        if (table.querySelector('[data-flower-table-preview]')) { template.innerHTML = render(token); syncPreviews(template.content, token); }
        template.content.replaceChildren();
        return;
      }
      if (!partial) {
        const columns = next.querySelector('colgroup')!;
        const priorColumns = table.querySelector('colgroup')!;
        if (!columns.isEqualNode(priorColumns)) priorColumns.replaceWith(columns);
        if (!next.tHead!.isEqualNode(table.tHead)) table.tHead!.replaceWith(next.tHead!);
        const style = next.parentElement!.getAttribute('style')!;
        if (table.parentElement!.getAttribute('style') !== style) table.parentElement!.setAttribute('style', style);
      }
      const body = table.tBodies[0] ?? (rows.length ? table.createTBody() : undefined);
      let previewChange = !partial;
      const incoming = Array.from(next.tBodies[0]?.rows ?? []);
      if (body) {
        for (let index = 0; index < incoming.length; index++) {
          const row = incoming[index], old = body.rows[from + index];
          if (!old) {
            previewChange ||= Boolean(row.querySelector('[data-flower-table-preview]'));
            body.append(row, '\n'); added(row); continue;
          }
          if (old.cells.length !== row.cells.length) { old.replaceWith(row); previewChange = true; continue; }
          for (const cell of Array.from(row.cells)) {
            const oldCell = old.cells[cell.cellIndex];
            if (oldCell.isEqualNode(cell) || retainPendingLink(oldCell, cell)) continue;
            previewChange ||= Boolean(oldCell.querySelector('[data-flower-table-preview]') || cell.querySelector('[data-flower-table-preview]'));
            const replacement = cell.cloneNode(true) as HTMLTableCellElement;
            oldCell.replaceWith(replacement); added(replacement, oldCell);
          }
        }
        while (body.rows.length > from + incoming.length) {
          const last = body.rows[body.rows.length - 1];
          previewChange ||= Boolean(last.querySelector('[data-flower-table-preview]'));
          if (last.nextSibling?.nodeType === Node.TEXT_NODE) last.nextSibling.remove();
          last.remove();
        }
        if (!body.rows.length) body.remove();
      }
      if (previewChange) {
        if (partial) template.innerHTML = render(token);
        syncPreviews(template.content, token);
      }
      template.content.replaceChildren();
    },
    dispose() { for (const owner of owners.values()) owner.dispose(); owners.clear(); },
  };
}
