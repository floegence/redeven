import { MessageSquare } from 'lucide-solid';
import { createSignal, createEffect, createMemo, For, onCleanup } from 'solid-js';
import type { TextSurface } from './textSurface';
import type { DocsWorkspace, Label } from './workspace';
import { commentSpan, type Discussion, type createDiscussions } from './Discussions';
import { hue, personName } from './People';
import type { Cursor, Peer } from './collaboration';

// Keep ephemeral presence separate from editor transactions and history.
export function CollaborationLayer(props: {
  w: DocsWorkspace;
  t: (l: Label) => string;
  surface?: TextSurface;
  state: ReturnType<typeof createDiscussions>;
  visible: boolean;
  write: boolean;
}) {
  const { w, t, state } = props;
  let layer!: HTMLDivElement;
  const [carets, setCarets] = createSignal<{ peer: Peer; x: number; y: number; h: number }[]>([]);
  const [markers, setMarkers] = createSignal<{ item: Discussion; y: number }[]>([]);
  const active = createMemo(() => props.visible && props.write && !!w.roster()?.peers.length && !w.head()?.archived);
  createEffect(() => {
    const s = props.surface;
    const id = w.head()?.id,
      revision = w.head()?.revision;
    if (!s || !id || !revision || !active()) return;
    let last = '',
      timer: number | undefined,
      disposed = false,
      sending = false,
      again = false;
    async function send() {
      timer = undefined;
      if (disposed || !id || !s || !revision) return;
      if (sending) {
        again = true;
        return;
      }
      const focused = s.node.contains(document.activeElement);
      const span = focused && !w.dirty() && !w.remote() && !w.composing() ? s.selected() : undefined;
      const cursor: Cursor = span ? { ...span, revision } : { start: 0, end: 0, revision: 0 };
      const key = JSON.stringify(cursor);
      if (last === key) return;
      sending = true;
      try {
        await w.cursor(id, cursor);
        last = key;
      } catch {
        /* The next selection or reconnect publishes the current position. */
      } finally {
        sending = false;
        if (again && !disposed) {
          again = false;
          queue();
        }
      }
    }
    function queue() {
      timer ??= window.setTimeout(() => void send(), 90);
    }
    document.addEventListener('selectionchange', queue);
    s.node.addEventListener('select', queue);
    s.node.addEventListener('focusin', queue);
    s.node.addEventListener('focusout', queue);
    queue();
    onCleanup(() => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener('selectionchange', queue);
      s.node.removeEventListener('select', queue);
      s.node.removeEventListener('focusin', queue);
      s.node.removeEventListener('focusout', queue);
    });
  });
  createEffect(() => {
    const surface = props.surface,
      revision = w.head()?.revision,
      peers = w.roster()?.peers ?? [],
      comments = state.anchored() ? state.active() : [],
      selected = state.open() ? state.selected() : '',
      draft = state.open() && !state.resolved() && !selected && state.canPost() ? state.anchor() : undefined;
    if (!surface || !revision || !props.visible || w.dirty() || w.composing() || w.remote()) {
      setCarets([]);
      setMarkers([]);
      return;
    }
    let frame = 0;
    const registry = globalThis.CSS?.highlights;
    const clear: (() => void)[] = [];
    function paint(name: string, ranges: Range[]) {
      if (!ranges.length || !registry || !globalThis.Highlight) return;
      const value = new Highlight(...ranges);
      registry.set(name, value);
      clear.push(() => {
        if (registry.get(name) === value) registry.delete(name);
      });
    }
    function render() {
      if (!surface || !layer?.isConnected) return;
      while (clear.length) clear.pop()!();
      const box = layer.getBoundingClientRect();
      const selections: Range[] = [],
        threads: Range[] = [],
        focus: Range[] = [];
      const inside = (at: number) => {
        const r = surface.rect(at);
        if (!r) return;
        const y = r.top - box.top;
        if (y < 0 || y > box.height) return;
        return { x: r.left - box.left, y, h: r.bottom - r.top };
      };
      setCarets(
        peers.flatMap((peer) => {
          const cursor = peer.cursor;
          if (!cursor || cursor.revision !== revision || cursor.end > w.draft().markdown.length) return [];
          const pos = inside(cursor.end);
          if (!pos) return [];
          const range = cursor.end > cursor.start ? surface.range(cursor) : undefined;
          if (range) selections.push(range);
          return [{ peer, ...pos }];
        }),
      );
      if (draft && !draft.cell && draft.revision === revision) {
        const quote = surface.range({ start: draft.offset, end: draft.offset + draft.quote.length });
        if (quote) focus.push(quote);
      }
      let bottom = -24;
      const items: { item: Discussion; y: number }[] = [];
      for (const item of comments) {
        if (item.offset < 0) continue;
        const span = commentSpan(item),
          range = surface.range(span);
        if (range) (item.id === selected ? focus : threads).push(range);
        const pos = inside(item.offset);
        if (pos) items.push({ item, y: pos.y });
      }
      items.sort((a, b) => a.y - b.y);
      for (const row of items) {
        row.y = Math.max(bottom + 24, row.y);
        bottom = row.y;
      }
      setMarkers(items);
      paint('docs-discussion', threads);
      paint('docs-active-discussion', focus);
      paint('docs-peer-selection', selections);
    }
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    };
    if (peers.length || comments.length) {
      const resize = new ResizeObserver(schedule);
      resize.observe(surface.node);
      resize.observe(layer);
      surface.node.addEventListener('scroll', schedule);
      onCleanup(() => {
        resize.disconnect();
        surface.node.removeEventListener('scroll', schedule);
      });
    }
    schedule();
    onCleanup(() => {
      cancelAnimationFrame(frame);
      while (clear.length) clear.pop()!();
    });
  });
  return (
    <div ref={layer} class="docs-live-layer">
      <For each={carets()}>
        {({ peer, x, y, h }) => (
          <span
            class="docs-peer-caret"
            style={{ left: x + 'px', top: y + 'px', height: h + 'px', '--peer': hue(peer.id) }}
            aria-label={personName(peer, t)}
          >
            <span>{personName(peer, t)}</span>
          </span>
        )}
      </For>
      <For each={markers()}>
        {({ item, y }) => (
          <button
            type="button"
            class="docs-comment-pin"
            style={{ top: y + 'px' }}
            aria-label={t('comments') + ' · ' + item.quote}
            title={item.first.message}
            aria-pressed={state.selected() === item.id && state.open()}
            onClick={() => state.select(item)}
          >
            <MessageSquare size={14} />
          </button>
        )}
      </For>
    </div>
  );
}
