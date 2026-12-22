import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { createEffect, createSignal, For, Show, onCleanup } from 'solid-js';
import { useI18n } from '../i18n';
import { applyMark, formats, marks, wrapSource } from './selectionMarks';
import { ChevronDown, Copy, MessageSquarePlus } from 'lucide-solid';
import { writingActions, type WritingAction } from './RediSidebar';
import type { Label } from './workspace';
import { sourceAnchor, type TextSurface } from './textSurface';

export function SelectionTools(props: {
  enabled: boolean;
  editable: boolean;
  surface?: TextSurface;
  redi: boolean;
  comment?: () => void;
  t: (key: Label) => string;
  open: (key?: WritingAction) => void;
}) {
  const { t } = props;
  const i18n = useI18n();
  const [available, setAvailable] = createSignal<ReturnType<typeof formats>>([]);
  const [writing, setWriting] = createSignal(false);
  const [hint, setHint] = createSignal('');
  let bar!: HTMLDivElement;
  createEffect(() => {
    if (!hint()) return;
    const timer = window.setTimeout(() => setHint(''), 2500);
    onCleanup(() => clearTimeout(timer));
  });
  function copy() {
    const node = props.surface?.node;
    if (!node) return;
    const text =
      node instanceof HTMLTextAreaElement
        ? node.value.slice(node.selectionStart, node.selectionEnd)
        : window.getSelection()?.toString();
    node.focus({ preventScroll: true });
    if (!text || document.execCommand('copy')) return;
    const fail = () => setHint(i18n.t('shell.notifications.clipboardCopyFailed'));
    if (navigator.clipboard) void navigator.clipboard.writeText(text).catch(fail);
    else fail();
  }
  const [position, setPosition] = createSignal<{ left: string; top: string }>();
  function launch(key?: WritingAction) {
    setPosition(undefined);
    setWriting(false);
    props.open(key);
  }
  createEffect(() => {
    const surface = props.surface,
      editable = props.editable,
      view = surface?.view;
    setPosition();
    setWriting(false);
    if (!props.enabled || !surface) {
      setPosition(undefined);
      return;
    }
    const main = bar.closest('main')!;
    let frame = 0;
    let origin: HTMLElement | undefined;
    let dragging = false;
    let anchor: DOMRect | undefined;
    let dismissed: string | undefined;
    function measure() {
      const keyboard = bar.contains(document.activeElement);
      const input = main.querySelector<HTMLTextAreaElement>('.docs-source');
      const rich = main.querySelector<HTMLElement>('.ProseMirror');
      const selection = window.getSelection();
      let rect: DOMRect | undefined;
      if (keyboard) rect = anchor;
      else if (input && input === document.activeElement) {
        const value = input.value.slice(input.selectionStart, input.selectionEnd);
        if (value.trim()) rect = sourceAnchor(input);
        setAvailable(editable && !value.includes('\n') ? marks.map(([name]) => ({ name, pressed: false })) : []);
        origin = input;
      } else if (
        rich &&
        (rich.contains(document.activeElement) ||
          (!rich.isContentEditable && document.activeElement === document.body)) &&
        selection?.rangeCount &&
        !selection.isCollapsed &&
        selection.toString().trim() &&
        !view?.dragging &&
        rich.contains(selection.anchorNode) &&
        rich.contains(selection.focusNode)
      ) {
        setAvailable(editable && view ? formats(view) : []);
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
      const rangeKey = input
        ? input.selectionStart + ':' + input.selectionEnd
        : view?.state.selection.from + ':' + view?.state.selection.to;
      if (dismissed === rangeKey && !keyboard) return;
      dismissed = undefined;
      anchor = rect;
      const bounds = main.getBoundingClientRect();
      const scroll = main.querySelector('.docs-scroll')!.getBoundingClientRect();
      if (!rect || rect.top < scroll.top || rect.bottom > scroll.bottom || dragging) {
        setPosition(undefined);
        setWriting(false);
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
        setWriting(false);
        dismissed = undefined;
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
      if (bar.contains(e.target as Node) && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const list = Array.from(bar.querySelectorAll('button'));
        e.preventDefault();
        list[
          (list.indexOf(e.target as HTMLButtonElement) + list.length + (e.key === 'ArrowLeft' ? -1 : 1)) % list.length
        ]?.focus();
      }
      if (e.altKey && e.key === 'F10') {
        e.preventDefault();
        bar.querySelector('button')?.focus();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const restore = bar.contains(document.activeElement);
        dismissed =
          origin instanceof HTMLTextAreaElement
            ? origin.selectionStart + ':' + origin.selectionEnd
            : view?.state.selection.from + ':' + view?.state.selection.to;
        setWriting(false);
        if (restore) origin?.focus({ preventScroll: true });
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
    main.addEventListener('focusin', schedule);
    main.addEventListener('keydown', key);
    main.addEventListener('scroll', schedule, true);
    const resize = new ResizeObserver(schedule);
    resize.observe(main);
    resize.observe(bar);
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
      main.removeEventListener('focusin', schedule);
      main.removeEventListener('keydown', key);
      main.removeEventListener('scroll', schedule, true);
    });
  });
  return (
    <div
      ref={bar}
      class="docs-selection"
      data-visible={!!position()}
      role="group"
      aria-keyshortcuts="Alt+F10"
      aria-label={t('selection')}
      style={{ ...position(), visibility: position() ? 'visible' : 'hidden' }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <Show when={!writing()}>
        <For each={marks}>
          {([name, label, Icon]) => (
            <Show when={available().find((m) => m.name === name)}>
              {(item) => (
                <button
                  type="button"
                  title={t(label)}
                  aria-label={t(label)}
                  aria-pressed={props.surface?.view ? item().pressed : undefined}
                  onClick={() => {
                    const s = props.surface;
                    if (!s || !props.editable || !s.node.isConnected) return;
                    if (s.view) {
                      applyMark(s.view, name);
                      setAvailable(formats(s.view));
                    } else if (s.node instanceof HTMLTextAreaElement) wrapSource(s.node, name);
                  }}
                >
                  <Icon size={16} />
                </button>
              )}
            </Show>
          )}
        </For>
        <Show when={available().length}>
          <hr />
        </Show>
        <button
          type="button"
          title={i18n.t('editContextMenu.copy')}
          aria-label={i18n.t('editContextMenu.copy')}
          onClick={copy}
        >
          <Copy size={16} />
        </button>
        <Show when={props.comment}>
          {(add) => (
            <button
              type="button"
              aria-label={t('addComment')}
              title={t('addComment')}
              onClick={() => {
                setPosition();
                add()();
              }}
            >
              <MessageSquarePlus size={16} />
            </button>
          )}
        </Show>
      </Show>
      <Show when={props.redi}>
        <Show when={!writing()}>
          <hr />
        </Show>
        <button type="button" title={t('redi')} aria-label={t('redi')} onClick={() => launch()}>
          <RediIcon size={20} />
        </button>
        <button
          type="button"
          class="docs-writing-toggle"
          aria-expanded={writing()}
          title={t('writingTools')}
          aria-label={t('writingTools')}
          onClick={() => setWriting(!writing())}
        >
          <ChevronDown size={14} />
        </button>
        <Show when={writing()}>
          <For each={writingActions}>
            {([name, Icon, key]) => (
              <button type="button" title={t(name)} aria-label={t(name)} onClick={() => launch(key)}>
                <Icon size={15} />
                <span>{t(name)}</span>
              </button>
            )}
          </For>
        </Show>
      </Show>
      <Show when={hint()}>
        <span role="status">{hint()}</span>
      </Show>
    </div>
  );
}
