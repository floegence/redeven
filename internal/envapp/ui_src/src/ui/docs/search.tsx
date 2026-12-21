import { createEffect, createMemo, createSignal, For, onCleanup, untrack } from 'solid-js';
import type { ResourceKind } from './ResourceIcon';
import type { DocsWorkspace, Summary } from './workspace';

type Hit = Summary & { snippet?: string };
type Results = { items: Hit[]; more: boolean };

// Search requests share the session transport and never put user text in URLs.
export function createSearch(
  w: DocsWorkspace,
  term: () => string,
  filter: () => string,
  kind: () => ResourceKind | '',
) {
  const [page, setPage] = createSignal<Results>({ items: [], more: false });
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [retry, setRetry] = createSignal(0);
  const key = createMemo(() => JSON.stringify([term(), filter(), kind()]));
  let load: ((more: boolean) => Promise<void>) | undefined;
  // Opening a hit updates personal visit metadata. Keep paged results unless
  // the change affects the selected filter, membership or a saved revision.
  const versions = createMemo(() => {
    if (!term()) return '';
    const scope = filter();
    return w
      .library()
      .map((row) =>
        [
          row.id,
          row.revision,
          row.space,
          row.team_folder,
          scope === 'recent' ? row.visited : scope === 'favorites' ? row.favorite : row.folder,
        ].join('/'),
      )
      .join('|');
  });
  let last = '';
  createEffect(() => {
    const current = key(),
      query = term(),
      scope = filter(),
      type = kind();
    versions();
    retry();
    const changed = current !== last;
    last = current;
    const controller = new AbortController();
    if (changed || !query) setPage({ items: [], more: false });
    setBusy(!!query);
    setFailed(false);
    if (!query) return;
    const fetchPage = async (more: boolean) => {
      setBusy(true);
      setFailed(false);
      const prior = more ? untrack(page).items : [];
      try {
        const result = await w.request<Results>(
          '/search',
          'POST',
          { query, filter: scope, kind: type || undefined, offset: prior.length },
          controller.signal,
        );
        if (!controller.signal.aborted) setPage({ items: [...prior, ...result.items], more: result.more });
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    };
    load = fetchPage;
    const timer = window.setTimeout(() => void fetchPage(false), 180);
    onCleanup(() => {
      controller.abort();
      window.clearTimeout(timer);
      load = undefined;
    });
  });
  const hits = createMemo(() => new Map(page().items.map((hit) => [hit.id, hit])));
  return {
    hits,
    busy,
    failed,
    more: () => page().more,
    next: () => {
      if (!busy()) void load?.(true);
    },
    retry: () => setRetry((n) => n + 1),
  };
}

export function literalPattern(text: string) {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'giu');
}
export function Match(props: { value: string; query: string }) {
  const parts = createMemo(() =>
    props.query ? props.value.split(new RegExp('(' + literalPattern(props.query).source + ')', 'giu')) : [props.value],
  );
  return <For each={parts()}>{(chunk, i) => (i() % 2 ? <mark>{chunk}</mark> : chunk)}</For>;
}

// CSS highlights leave the ProseMirror document and undo history untouched.
export function highlightEditor(root: HTMLElement, term: string, reveal = false) {
  if (!term || !globalThis.CSS?.highlights || !globalThis.Highlight) return;
  const matches = new Highlight();
  const pattern = literalPattern(term);
  for (const block of root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre')) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const spans: { node: Node; start: number; end: number }[] = [];
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = text.length;
      text += node.nodeValue;
      spans.push({ node, start, end: text.length });
    }
    let i = 0;
    for (const match of text.matchAll(pattern)) {
      const start = match.index,
        end = start + match[0].length;
      while (spans[i].end <= start) i++;
      const range = document.createRange();
      range.setStart(spans[i].node, start - spans[i].start);
      while (spans[i].end < end) i++;
      range.setEnd(spans[i].node, end - spans[i].start);
      if (reveal && !matches.size) {
        const scroll = root.closest<HTMLElement>('.docs-scroll');
        if (scroll) {
          const bounds = scroll.getBoundingClientRect(),
            at = range.getBoundingClientRect();
          scroll.scrollTop += at.top - bounds.top - bounds.height / 3;
        }
      }
      matches.add(range);
      if (matches.size >= 500) break;
    }
    if (matches.size >= 500) break;
  }
  CSS.highlights.set('docs-search-match', matches);
  return () => {
    if (CSS.highlights.get('docs-search-match') === matches) CSS.highlights.delete('docs-search-match');
  };
}
