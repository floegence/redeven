import { createEffect, createSignal, For, onCleanup } from 'solid-js';
import { Sparkles } from 'lucide-solid';
import { writingActions, type WritingAction } from './RediSidebar';
import type { Label } from './workspace';

// Native textareas expose offsets but no range geometry. Mirror only the
// prefix through the selected endpoint, with the editor's exact line wrapping.
export function sourceAnchor(input: HTMLTextAreaElement, offset?: number) {
  if (offset === undefined && input.selectionStart === input.selectionEnd) return;
  const mirror = document.createElement('div');
  const style = getComputedStyle(input);
  for (const key of [
    'font',
    'letterSpacing',
    'lineHeight',
    'padding',
    'wordSpacing',
    'tabSize',
    'direction',
    'textIndent',
  ] as const)
    mirror.style[key] = style[key];
  const box = input.getBoundingClientRect();
  Object.assign(mirror.style, {
    position: 'fixed',
    visibility: 'hidden',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    boxSizing: 'border-box',
    width: input.clientWidth + 'px',
    left: box.left + input.clientLeft - input.scrollLeft + 'px',
    top: box.top + input.clientTop - input.scrollTop + 'px',
  });
  const marker = document.createElement('span');
  const end = offset ?? (input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd);
  marker.textContent = input.value.slice(end, end + 1) || ' ';
  mirror.append(input.value.slice(0, end), marker);
  input.parentElement!.append(mirror);
  const rect = marker.getBoundingClientRect();
  mirror.remove();
  if (offset === undefined && (rect.top < box.top || rect.bottom > box.bottom)) return;
  return rect;
}

export function SelectionTools(props: {
  enabled: boolean;
  t: (key: Label) => string;
  open: (key?: WritingAction) => void;
}) {
  const { t } = props;
  let bar!: HTMLDivElement;
  const [position, setPosition] = createSignal<{ left: string; top: string }>();
  function launch(key?: WritingAction) {
    setPosition(undefined);
    props.open(key);
  }
  createEffect(() => {
    if (!props.enabled) {
      setPosition(undefined);
      return;
    }
    const main = bar.closest('main')!;
    let frame = 0;
    let origin: HTMLElement | undefined;
    let dragging = false;
    function measure() {
      if (bar.contains(document.activeElement)) return;
      const input = main.querySelector<HTMLTextAreaElement>('.docs-source');
      const rich = main.querySelector<HTMLElement>('.ProseMirror');
      const selection = window.getSelection();
      let rect: DOMRect | undefined;
      if (input && input === document.activeElement) {
        rect = sourceAnchor(input);
        origin = input;
      } else if (
        rich &&
        rich.contains(document.activeElement) &&
        selection?.rangeCount &&
        !selection.isCollapsed &&
        rich.contains(selection.anchorNode) &&
        rich.contains(selection.focusNode)
      ) {
        const range = selection.getRangeAt(0);
        const boxes = range.getClientRects();
        rect =
          boxes[
            selection.focusNode === range.startContainer && selection.focusOffset === range.startOffset
              ? 0
              : boxes.length - 1
          ];
        origin = rich;
      }
      const bounds = main.getBoundingClientRect();
      const scroll = main.querySelector('.docs-scroll')!.getBoundingClientRect();
      if (!rect || rect.top < scroll.top || rect.bottom > scroll.bottom || dragging) {
        setPosition(undefined);
        return;
      }
      const left = Math.max(
        6,
        Math.min(bounds.width - bar.offsetWidth - 6, rect.left + rect.width / 2 - bounds.left - bar.offsetWidth / 2),
      );
      const formatBottom = main.querySelector('.docs-format')?.getBoundingClientRect().bottom ?? scroll.top;
      const top =
        rect.top - Math.max(scroll.top, formatBottom) > bar.offsetHeight + 12
          ? rect.top - bounds.top - bar.offsetHeight - 8
          : rect.bottom - bounds.top + 8;
      setPosition({ left: left + 'px', top: Math.min(bounds.height - bar.offsetHeight - 6, top) + 'px' });
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    function down(e: PointerEvent) {
      if (!bar.contains(e.target as Node)) {
        dragging = true;
        setPosition(undefined);
      }
    }
    function up() {
      if (!dragging) return;
      dragging = false;
      schedule();
    }
    function key(e: KeyboardEvent) {
      if (!position() || e.isComposing) return;
      if (e.altKey && e.key === 'F10') {
        e.preventDefault();
        bar.querySelector('button')?.focus();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (bar.contains(document.activeElement)) origin?.focus();
        cancelAnimationFrame(frame);
        setPosition(undefined);
      }
    }
    document.addEventListener('selectionchange', schedule);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    main.addEventListener('select', schedule, true);
    main.addEventListener('pointerdown', down);
    main.addEventListener('focusout', schedule);
    main.addEventListener('keydown', key);
    main.addEventListener('scroll', schedule, true);
    const resize = new ResizeObserver(schedule);
    resize.observe(main);
    schedule();
    onCleanup(() => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      document.removeEventListener('selectionchange', schedule);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      main.removeEventListener('select', schedule, true);
      main.removeEventListener('pointerdown', down);
      main.removeEventListener('focusout', schedule);
      main.removeEventListener('keydown', key);
      main.removeEventListener('scroll', schedule, true);
    });
  });
  return (
    <div
      ref={bar}
      class="docs-selection"
      role="group"
      aria-keyshortcuts="Alt+F10"
      aria-label={t('selection')}
      style={{ ...position(), visibility: position() ? 'visible' : 'hidden' }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button type="button" title={t('redi')} aria-label={t('redi')} onClick={() => launch()}>
        <Sparkles size={16} />
      </button>
      <For each={writingActions}>
        {([name, Icon, key]) => (
          <button type="button" title={t(name)} aria-label={t(name)} onClick={() => launch(key)}>
            <Icon size={15} />
            <span>{t(name)}</span>
          </button>
        )}
      </For>
    </div>
  );
}
