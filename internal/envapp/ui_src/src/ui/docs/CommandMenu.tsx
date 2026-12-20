import { createSignal, createMemo, For, onMount, onCleanup, createUniqueId } from 'solid-js';
import {
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  CodeXml,
  Table2,
  Slash,
} from 'lucide-solid';
import { resolveAnchoredOverlayPosition } from '../primitives/anchoredOverlay';
import { sourceAnchor } from './SelectionTools';
import { blocks, canInsertBlock, type Block, type RichCommand } from './structure';
import type { Label } from './workspace';

const icons = {
  heading1: Heading1,
  heading2: Heading2,
  heading3: Heading3,
  list: List,
  numbers: ListOrdered,
  tasks: ListChecks,
  quote: Quote,
  codeBlock: CodeXml,
  table: Table2,
  literalSlash: Slash,
};

// The filter is transient UI, so typing a command cannot autosave half a query.
export function CommandMenu(props: {
  t: (key: Label) => string;
  rich: RichCommand;
  source: (markdown: string) => void;
}) {
  const { t } = props;
  const id = createUniqueId();
  const [query, setQuery] = createSignal('');
  const [index, setIndex] = createSignal(0);
  const [position, setPosition] = createSignal<{ left: string; top: string }>();
  const choices = createMemo(() =>
    blocks.filter(([key]) => (t(key) + ' ' + key).toLowerCase().includes(query().trim().toLowerCase())),
  );
  let root!: HTMLDivElement;
  let filter!: HTMLInputElement;
  let origin: HTMLElement | undefined;
  let execute: ((id: Block) => void) | undefined;
  function hide(focus = false) {
    setPosition(undefined);
    if (focus) origin?.focus({ preventScroll: true });
    execute = undefined;
  }
  function apply(key: Block) {
    const run = execute;
    hide(true);
    run?.(key);
  }
  function launch(event: KeyboardEvent | InputEvent) {
    if (position() || event.isComposing || !event.cancelable || !(event.target instanceof HTMLElement)) return;
    if (
      event instanceof KeyboardEvent
        ? event.key !== '/' || event.altKey || event.metaKey || event.ctrlKey
        : event.data !== '/' || event.inputType !== 'insertText'
    )
      return;
    const node = event.target;
    let rect: DOMRect | undefined;
    if (node instanceof HTMLTextAreaElement && node.classList.contains('docs-source')) {
      const before = node.value,
        at = node.selectionStart;
      if (at !== node.selectionEnd || !canInsertBlock(before, at)) return;
      rect = sourceAnchor(node, at);
      execute = (key) => {
        const value = blocks.find((b) => b[0] === key)![1];
        if (!node.isConnected || node.value !== before) return;
        node.setRangeText(value, at, at, 'end');
        props.source(node.value);
        const next = at + (key === 'codeBlock' ? 4 : key === 'table' ? 2 : value.length);
        node.setSelectionRange(next, next);
      };
    } else if (node.classList.contains('ProseMirror')) {
      execute = props.rich();
      if (!execute) return;
      const selection = document.getSelection();
      const r = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : undefined;
      rect = r?.height
        ? r
        : (selection?.anchorNode instanceof HTMLElement ? selection.anchorNode : node).getBoundingClientRect();
    } else return;
    if (!rect) return;
    event.preventDefault();
    event.stopPropagation();
    origin = node;
    setQuery('');
    setIndex(0);
    const bounds = root.closest('main')!.getBoundingClientRect();
    const result = resolveAnchoredOverlayPosition({
      anchorRect: {
        top: rect.top - bounds.top,
        bottom: rect.bottom - bounds.top,
        left: rect.left - bounds.left,
        right: rect.left - bounds.left,
        width: 0,
        height: rect.height,
      },
      overlaySize: { width: root.offsetWidth, height: root.offsetHeight },
      viewport: { width: bounds.width, height: bounds.height },
      gap: 6,
      margin: 8,
    });
    setPosition({ left: result.left + 'px', top: result.top + 'px' });
    queueMicrotask(() => {
      filter.focus({ preventScroll: true });
      root.querySelector('[role=listbox]')!.scrollTop = 0;
    });
  }
  onMount(() => {
    const main = root.closest('main')!;
    const dismiss = (e: Event) => {
      if (position() && !root.contains(e.target as Node)) hide(e.type === 'scroll');
    };
    main.addEventListener('keydown', launch, true);
    main.addEventListener('beforeinput', launch, true);
    document.addEventListener('pointerdown', dismiss, true);
    main.addEventListener('scroll', dismiss, true);
    onCleanup(() => {
      main.removeEventListener('keydown', launch, true);
      main.removeEventListener('beforeinput', launch, true);
      document.removeEventListener('pointerdown', dismiss, true);
      main.removeEventListener('scroll', dismiss, true);
    });
  });
  return (
    <div ref={root} class="docs-command" style={{ ...position(), visibility: position() ? 'visible' : 'hidden' }}>
      <input
        ref={filter}
        role="combobox"
        aria-expanded={!!position()}
        aria-label={t('commands')}
        aria-controls={id}
        aria-activedescendant={choices()[index()] ? id + '-' + index() : undefined}
        placeholder={t('commands')}
        value={query()}
        onInput={(e) => {
          setQuery(e.currentTarget.value);
          setIndex(0);
        }}
        onBlur={(e) => {
          if (!root.contains(e.relatedTarget as Node | null)) hide();
        }}
        onKeyDown={(e) => {
          if (e.isComposing) return;
          const n = choices().length;
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            hide(true);
          } else if (e.key === '/' && !query()) {
            e.preventDefault();
            apply('literalSlash');
          } else if (n && e.key === 'Enter') {
            e.preventDefault();
            apply(choices()[index()][0]);
          } else if (n && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setIndex((index() + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
            root.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
          }
        }}
      />
      <div role="listbox" id={id} aria-label={t('commands')}>
        <For each={choices()} fallback={<p>{t('empty')}</p>}>
          {([key], i) => {
            const Icon = icons[key];
            return (
              <button
                type="button"
                tabIndex={-1}
                role="option"
                id={id + '-' + i()}
                aria-selected={i() === index()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => apply(key)}
              >
                <Icon size={16} />
                {t(key)}
              </button>
            );
          }}
        </For>
      </div>
    </div>
  );
}
