import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import {
  CopyPlus,
  EllipsisVertical,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListChecks,
  ListOrdered,
  MessageSquarePlus,
  Pilcrow,
  Quote,
  SquarePlus,
  Trash2,
} from 'lucide-solid';
import { createEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { WorkspacePanel } from './WorkspacePanel';
import type { Label } from './workspace';

const styles = [
  ['plain', Pilcrow],
  ['heading1', Heading1],
  ['heading2', Heading2],
  ['heading3', Heading3],
  ['list', List],
  ['numbers', ListOrdered],
  ['tasks', ListChecks],
  ['quote', Quote],
] as const;
export type BlockStyle = (typeof styles)[number][0];
type Target = { element: HTMLElement; doc: ProseNode; block: ProseNode; start: number };

// A sibling of the writing surface. Never add chrome or selection decorations
// to the document that ProseMirror serializes, copies or shares with peers.
export function BlockMenu(props: {
  view: EditorView;
  revision: number;
  t: (key: Label) => string;
  format: (key: BlockStyle) => void;
  redi?: () => void;
  comment?: () => void;
}) {
  const { view, t } = props;
  const [target, setTarget] = createSignal<Target>();
  const [open, setOpen] = createSignal(false);
  const [roomBefore, setRoomBefore] = createSignal(false);
  let rail!: HTMLDivElement;
  let page!: HTMLElement;
  let keyboard = false;
  function clear() {
    keyboard = false;
    setOpen(false);
    setTarget();
  }
  function measure() {
    const item = target();
    if (!item) return;
    if (!item.element.isConnected || item.doc !== view.state.doc) return clear();
    const box = item.element.getBoundingClientRect();
    const sheet = page.getBoundingClientRect();
    setRoomBefore(box.left >= 260);
    rail.style.top = box.top - sheet.top + 'px';
    rail.style.left = box.left - sheet.left + 'px';
    rail.style.width = box.width + 'px';
    rail.style.height = box.height + 'px';
    rail.style.setProperty(
      '--first-line',
      Math.min(box.height, parseFloat(getComputedStyle(item.element).lineHeight) || 28) + 'px',
    );
  }
  function point(element: HTMLElement) {
    if (target()?.element === element && target()?.doc === view.state.doc) return;
    const doc = view.state.doc;
    const pos = view.posAtDOM(element, 0);
    if (pos < 0 || pos > doc.content.size) return clear();
    const resolved = doc.resolve(pos);
    if (!resolved.depth) return clear();
    const start = resolved.before(1);
    if (view.nodeDOM(start) !== element) return clear();
    setTarget({ element, block: resolved.node(1), start, doc });
    measure();
  }
  function hover(e: PointerEvent) {
    if (open() || e.buttons || view.composing || rail.contains(e.target as Node)) return;
    const element = (e.target as Element).closest<HTMLElement>('.ProseMirror > *');
    if (element?.parentElement === view.dom) point(element);
    else if (!rail.contains(document.activeElement)) clear();
  }
  function tap(e: PointerEvent) {
    if (e.pointerType !== 'mouse' && view.state.selection.empty) hover(e);
  }
  function leave(e: PointerEvent) {
    // Touch pointers leave immediately after pointerup, even without moving.
    if (e.pointerType === 'mouse' && !open() && !rail.contains(document.activeElement)) clear();
  }
  function shortcut(e: KeyboardEvent) {
    if (e.isComposing || view.composing || !e.altKey || e.key !== 'F9' || !view.editable) return;
    const { $from } = view.state.selection;
    if (!$from.depth) return;
    const element = view.nodeDOM($from.before(1));
    if (!(element instanceof HTMLElement)) return;
    e.preventDefault();
    point(element);
    const button = rail.querySelector('button');
    keyboard = true;
    button?.scrollIntoView({ block: 'nearest' });
    button?.click();
  }
  onMount(() => {
    page = rail.closest('.docs-sheet')!;
    page.addEventListener('pointermove', hover);
    page.addEventListener('pointerleave', leave);
    view.dom.setAttribute('aria-keyshortcuts', 'Alt+F9');
    view.dom.addEventListener('pointerup', tap);
    view.dom.addEventListener('keydown', shortcut);
    view.dom.addEventListener('pointerdown', clear);
    onCleanup(() => {
      page.removeEventListener('pointermove', hover);
      page.removeEventListener('pointerleave', leave);
      view.dom.removeAttribute('aria-keyshortcuts');
      view.dom.removeEventListener('pointerup', tap);
      view.dom.removeEventListener('keydown', shortcut);
      view.dom.removeEventListener('pointerdown', clear);
    });
  });
  createEffect(() => {
    const item = target();
    if (!item) return;
    void props.revision;
    if (item.doc !== view.state.doc) return clear();
    const observer = new ResizeObserver(measure);
    observer.observe(view.dom);
    observer.observe(item.element);
    onCleanup(() => observer.disconnect());
  });
  function actions(item: Target, close: () => void) {
    const { block, start, doc } = item;
    const end = start + block.nodeSize;
    const text = block.type.name === 'paragraph' || block.type.name === 'heading';
    const active = block.type.name === 'heading' ? 'heading' + block.attrs.level : 'plain';
    function run(action: BlockStyle | 'redi' | 'addComment' | 'insertBelow' | 'duplicateBlock' | 'deleteBlock') {
      close();
      if (view.isDestroyed || !view.editable || view.composing || view.state.doc !== doc || target() !== item) return;
      clear();
      const tr = view.state.tr;
      if (action === 'deleteBlock') {
        tr.delete(start, end);
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(start, tr.doc.content.size))));
      } else if (action === 'insertBelow' || action === 'duplicateBlock') {
        tr.insert(end, action === 'insertBelow' ? view.state.schema.nodes.paragraph.create() : block);
        tr.setSelection(TextSelection.near(tr.doc.resolve(end + 1)));
      } else {
        const select = action === 'redi' || action === 'addComment';
        tr.setSelection(TextSelection.create(doc, start + 1, select ? end - 1 : start + 1));
      }
      view.dispatch(tr.scrollIntoView());
      view.focus();
      if (action === 'redi') props.redi?.();
      else if (action === 'addComment') props.comment?.();
      else if (action !== 'insertBelow' && action !== 'duplicateBlock' && action !== 'deleteBlock')
        props.format(action);
    }
    return (
      <>
        <Show when={text && block.textContent.trim() && props.redi}>
          <button type="button" onClick={() => run('redi')}>
            <RediIcon size={16} />
            {t('redi')}
          </button>
        </Show>
        <Show when={text}>
          <div
            class="docs-block-styles"
            onKeyDown={(e) => {
              if (!(e.target instanceof HTMLButtonElement) || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
              const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
              const index = buttons.indexOf(e.target);
              e.preventDefault();
              buttons[(index + buttons.length + (e.key === 'ArrowLeft' ? -1 : 1)) % buttons.length]?.focus();
            }}
          >
            <For each={styles}>
              {([key, Icon]) => (
                <button
                  type="button"
                  aria-pressed={key === active}
                  title={t(key)}
                  aria-label={t(key)}
                  onClick={() => run(key)}
                >
                  <Icon size={16} />
                </button>
              )}
            </For>
          </div>
          <hr />
          <Show when={block.textContent.trim() && props.comment}>
            <button type="button" onClick={() => run('addComment')}>
              <MessageSquarePlus />
              {t('addComment')}
            </button>
          </Show>
        </Show>
        <button type="button" onClick={() => run('insertBelow')}>
          <SquarePlus />
          {t('insertBelow')}
        </button>
        <button type="button" onClick={() => run('duplicateBlock')}>
          <CopyPlus />
          {t('duplicateBlock')}
        </button>
        <button type="button" class="docs-block-delete" onClick={() => run('deleteBlock')}>
          <Trash2 />
          {t('deleteBlock')}
        </button>
      </>
    );
  }
  return (
    <div ref={rail} class="docs-block-anchor" data-open={open()}>
      <Show keyed when={target()}>
        {(item) => (
          <WorkspacePanel
            class="docs-block-action"
            shortcut="Alt+F9"
            end={roomBefore()}
            label={t('blockActions')}
            panelClass="docs-command-panel docs-block-menu"
            trigger={<EllipsisVertical size={17} />}
            onOpenChange={(visible) => {
              setOpen(visible);
              if (!visible && keyboard) {
                keyboard = false;
                queueMicrotask(() => {
                  if (!view.isDestroyed && rail.contains(document.activeElement)) view.focus();
                });
              }
            }}
          >
            {(close) => actions(item, close)}
          </WorkspacePanel>
        )}
      </Show>
    </div>
  );
}
