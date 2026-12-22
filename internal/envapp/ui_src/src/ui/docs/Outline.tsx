import { createSignal, createEffect, For, onCleanup, onMount } from 'solid-js';
import { ChevronsLeft } from 'lucide-solid';
import { useI18n } from '../i18n';
import type { Label } from './workspace';
import { sourceAnchor } from './textSurface';
import { sourceHeadings, type Heading } from './structure';

export function Outline(props: {
  t: (key: Label) => string;
  markdown: string;
  expanded: boolean;
  source: boolean;
  bound: boolean;
  jump: (node: HTMLElement) => void;
  close: () => void;
}) {
  const { t } = props;
  const i18n = useI18n();
  const [headings, setHeadings] = createSignal<Heading[]>([]);
  const [active, setActive] = createSignal(0);
  let root!: HTMLElement;
  const main = () => root.closest('main')!;
  const scroller = () => main().querySelector<HTMLElement>('.docs-scroll')!;
  const source = () => main().querySelector<HTMLTextAreaElement>('.docs-source');
  const start = () =>
    Math.max(
      scroller().getBoundingClientRect().top,
      main().querySelector('.docs-format')?.getBoundingClientRect().bottom ?? 0,
    ) + 16;
  let destination: HTMLElement | undefined;
  function track() {
    if (destination && destination.isConnected && destination.contains(document.getSelection()?.anchorNode ?? null)) {
      const box = destination.getBoundingClientRect();
      if (box.top >= start() - 4 && box.top < scroller().getBoundingClientRect().bottom) return;
    }
    destination = undefined;
    const input = source();
    const edge = input ? input.selectionStart : start() + 2;
    const list = headings();
    let lo = 0,
      hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const h = list[mid];
      if ((h.node?.getBoundingClientRect().top ?? h.offset) <= edge) lo = mid + 1;
      else hi = mid;
    }
    setActive(Math.max(0, lo - 1));
  }
  createEffect(() => {
    const markdown = props.markdown,
      sourceMode = props.source,
      ready = props.bound;
    const frame = requestAnimationFrame(() => {
      if (sourceMode) setHeadings(sourceHeadings(markdown));
      else if (ready)
        setHeadings(
          Array.from(main().querySelectorAll<HTMLElement>('.ProseMirror :is(h1,h2,h3,h4,h5,h6)'), (node, offset) => ({
            node,
            offset,
            title: node.textContent ?? '',
            level: Number(node.tagName[1]),
          })),
        );
      else setHeadings([]);
      track();
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  onMount(() => {
    const scroll = scroller();
    scroll.addEventListener('scroll', track, true);
    document.addEventListener('selectionchange', track);
    onCleanup(() => {
      scroll.removeEventListener('scroll', track, true);
      document.removeEventListener('selectionchange', track);
    });
  });
  createEffect(() => {
    const index = active();
    if (!props.expanded) return;
    const frame = requestAnimationFrame(() => {
      const list = root.querySelector('div');
      const row = list?.children[index];
      if (!list || !row) return;
      const bounds = list.getBoundingClientRect(),
        box = row.getBoundingClientRect();
      if (box.top < bounds.top) list.scrollTop += box.top - bounds.top;
      else if (box.bottom > bounds.bottom) list.scrollTop += box.bottom - bounds.bottom;
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  function jump(h: Heading, i: number) {
    const scroll = scroller();
    const input = source();
    if (input) {
      const rect = sourceAnchor(input, h.offset);
      if (!rect) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(h.offset, h.offset);
      input.scrollTop += rect.top - input.getBoundingClientRect().top - 18;
      scroll.scrollTop += input.getBoundingClientRect().top - start();
    } else if (h.node?.isConnected) {
      const node = h.node;
      destination = node;
      props.jump(node);
      const align = () => {
        if (!node.isConnected || !scroll.isConnected) return;
        const bar = scroll.querySelector('.docs-format');
        const top = scroll.getBoundingClientRect().top + (bar?.getBoundingClientRect().height ?? 0) + 16;
        scroll.scrollTop += node.getBoundingClientRect().top - top;
      };
      align();
      requestAnimationFrame(align);
    }
    setActive(i);
    if (getComputedStyle(root).position === 'absolute') props.close();
  }
  return (
    <nav
      class="docs-outline"
      inert={!props.expanded}
      ref={root}
      aria-label={t('outline')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') props.close();
      }}
    >
      <header>
        <strong>{t('outline')}</strong>
        <span class="docs-space" />
        <button type="button" class="docs-icon" aria-label={i18n.t('common.actions.close')} onClick={props.close}>
          <ChevronsLeft />
        </button>
      </header>
      <div>
        <For each={headings()} fallback={<p>{t('noHeadings')}</p>}>
          {(h, i) => (
            <button
              type="button"
              title={h.title}
              style={{ 'padding-inline-start': 10 + (h.level - 1) * 12 + 'px' }}
              aria-current={active() === i() ? 'location' : undefined}
              onClick={() => jump(h, i())}
            >
              {h.title || t('blank')}
            </button>
          )}
        </For>
      </div>
    </nav>
  );
}
