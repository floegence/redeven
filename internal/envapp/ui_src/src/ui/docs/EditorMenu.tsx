import { useContextMenuActions } from '@floegence/floe-webapp-core/ui';
import { tableActions, tableState } from './tableTools';
import { applyMark, formats, marks } from './selectionMarks';
import { undo, redo, undoDepth, redoDepth } from '@milkdown/kit/prose/history';
import { AllSelection, TextSelection } from '@milkdown/kit/prose/state';
import {
  Clipboard,
  Copy,
  ExternalLink,
  Link,
  MessageSquarePlus,
  Redo2,
  Scissors,
  TextSelect,
  Undo2,
} from 'lucide-solid';
import { createEffect, createSignal, on, onCleanup, onMount, Show, type Component } from 'solid-js';
import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { useI18n } from '../i18n';
import { FloatingContextMenu, type FloatingContextMenuItem } from '../widgets/FloatingContextMenu';
import { sourceAnchor, type TextSurface } from './textSurface';
import { bytes } from './documentText';
import type { Label } from './workspace';

type Menu = { cell?: number; focusContainer: boolean; x: number; y: number; items: FloatingContextMenuItem[] };
export function EditorMenu(props: {
  surface: TextSurface;
  editable: boolean;
  markdown: string;
  t: (key: Label) => string;
  redi?: (document?: boolean) => void;
  comment?: () => void;
}) {
  const {
    surface: { node, view },
    t,
  } = props;
  const source = node instanceof HTMLTextAreaElement ? node : undefined;
  const globalMenu = useContextMenuActions();
  const i18n = useI18n();
  const [menu, setMenu] = createSignal<Menu>();
  const [hint, setHint] = createSignal('');
  const close = () => setMenu();
  createEffect(() => {
    const position = menu()?.cell;
    if (position === undefined) return;
    const preview = props.surface.previewCell;
    preview?.(position);
    onCleanup(() => preview?.());
  });
  createEffect(on([() => props.markdown, () => props.editable], close, { defer: true }));
  createEffect(() => {
    if (!hint()) return;
    const timer = setTimeout(() => setHint(''), 3500);
    onCleanup(() => clearTimeout(timer));
  });
  function open(event: MouseEvent | KeyboardEvent) {
    const key = event instanceof KeyboardEvent;
    if (
      event.defaultPrevented ||
      view?.composing ||
      (key && (event.isComposing || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))))
    )
      return;
    const origin = event.target;
    if (!(origin instanceof Element) || origin.closest('.sheet-live-mount,input,button')) return;
    const link = origin.closest<HTMLAnchorElement>('a[href],a.docs-internal-link');
    const sel = document.getSelection();
    const range =
      sel?.rangeCount && node.contains(sel.getRangeAt(0).commonAncestorContainer)
        ? sel.getRangeAt(0).cloneRange()
        : undefined;
    const from = source?.selectionStart ?? 0,
      to = source?.selectionEnd ?? 0;
    const text = source ? source.value.slice(from, to) : (range?.toString() ?? '');
    const chosen = !!text.trim();
    const editable = props.editable;
    const state = view?.state;
    const before = props.markdown;
    const current = () =>
      node.isConnected &&
      !node.closest('[inert]') &&
      editable === props.editable &&
      before === props.markdown &&
      !view?.isDestroyed &&
      !view?.composing &&
      view?.state.doc === state?.doc;
    function restore() {
      node.focus({ preventScroll: true });
      if (source) source.setSelectionRange(from, to);
      else if (range && node.contains(range.commonAncestorContainer)) {
        sel?.removeAllRanges();
        sel?.addRange(range);
        if (view && editable && !range.collapsed) {
          const start = view.posAtDOM(range.startContainer, range.startOffset, 1),
            end = view.posAtDOM(range.endContainer, range.endOffset, -1);
          const doc = view.state.doc;
          if (
            start >= 0 &&
            end >= start &&
            end <= doc.content.size &&
            doc.resolve(start).parent.inlineContent &&
            doc.resolve(end).parent.inlineContent
          ) {
            view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, start, end)));
          }
        }
      }
    }
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    const mod = mac ? '⌘' : 'Ctrl+';
    const items: FloatingContextMenuItem[] = [];
    function add(id: string, label: string, icon: Component<{ class?: string }>, run: () => void, shortcut?: string) {
      items.push({
        id,
        label,
        icon,
        kind: 'action',
        shortcut,
        onSelect() {
          close();
          if (current()) {
            restore();
            run();
          }
        },
      });
    }
    function group() {
      if (items.length && items.at(-1)?.kind === 'action')
        items.push({ id: 'line-' + items.length, kind: 'separator' });
    }
    // Without a selection, target the paragraph at the pointer (or caret).
    // Only the two actions that explicitly use a passage change the selection.
    const pos =
      !text && !link && view && editable
        ? key
          ? view.state.selection.head
          : view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        : undefined;
    const hit = pos !== undefined && state ? state.doc.resolve(pos) : undefined;
    const paragraph = hit?.parent.isTextblock && hit.parent.textContent.trim() ? hit : undefined;
    const passage = chosen ? text : paragraph?.parent.textContent;
    function applyToText(action?: () => void) {
      if (paragraph && view) {
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, paragraph.start(), paragraph.end())),
        );
        view.focus();
      }
      action?.();
    }
    let cellPosition: number | undefined;
    const cell = origin.closest('td,th');
    if (editable && view && state && props.surface.table && (key || cell)) {
      const clicked = !key && cell ? TextSelection.near(state.doc.resolve(view.posAtDOM(cell, 0))) : undefined;
      const table = tableState(clicked ? state.apply(state.tr.setSelection(clicked)) : state);
      if (table) cellPosition = clicked?.from ?? state.selection.from;
      if (table)
        for (const [name, icon] of tableActions) {
          if (table.can(name))
            add(name, t(name), icon, () => {
              if (clicked) view.dispatch(view.state.tr.setSelection(clicked));
              props.surface.table?.(name);
            });
        }
      group();
    }
    if (props.redi && (!link || chosen) && (!passage || bytes(passage) <= 65536))
      add(
        'ask-flower',
        t('redi'),
        (p) => <RediIcon class={p.class} size={16} />,
        () => applyToText(() => props.redi?.(!passage)),
      );
    if (passage && props.comment && bytes(passage) <= 4096)
      add('comment', t('addComment'), MessageSquarePlus, () => applyToText(props.comment));
    group();
    if (link) {
      add('open-link', i18n.t('editContextMenu.openLink'), ExternalLink, () => link.click());
      if (link.href && navigator.clipboard)
        add(
          'copy-link',
          i18n.t('editContextMenu.copyLink'),
          Link,
          () =>
            void navigator.clipboard
              .writeText(link.href)
              .catch(() => setHint(i18n.t('shell.notifications.clipboardCopyFailed'))),
        );
      group();
    }
    function clip(id: 'copy' | 'cut' | 'paste', icon: typeof Copy, key: string) {
      const shortcut = mod + key;
      add(
        id,
        i18n.t(`editContextMenu.${id}`),
        icon,
        async () => {
          try {
            if (document.execCommand(id)) return;
            if (id === 'copy') return await navigator.clipboard.writeText(text);
            if (id === 'paste') {
              const value = await navigator.clipboard.readText();
              if (
                !current() ||
                document.activeElement !== node ||
                (source
                  ? from !== source.selectionStart || to !== source.selectionEnd
                  : !view?.state.selection.eq(state!.selection))
              )
                return;
              if (view ? view.pasteText(value) : document.execCommand('insertText', false, value)) return;
            }
          } catch {
            /* Keyboard clipboard access can still be available. */
          }
          if (current()) setHint(t('clipHint') + ' ' + shortcut);
        },
        shortcut,
      );
    }
    if (text && editable) clip('cut', Scissors, 'X');
    if (text) clip('copy', Copy, 'C');
    if (editable && (navigator.clipboard || document.queryCommandEnabled('paste'))) clip('paste', Clipboard, 'V');
    if (before)
      add(
        'select-all',
        i18n.t('editContextMenu.selectAll'),
        TextSelect,
        () => {
          if (source) source.select();
          else if (view && editable) view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)));
          else sel?.selectAllChildren(node);
        },
        mod + 'A',
      );
    group();
    if (editable && state && view && chosen && !state.selection.empty) {
      const available = formats(view);
      for (const [mark, label, icon, key] of marks) {
        if (available.some((item) => item.name === mark))
          add(label, t(label), icon, () => applyMark(view, mark), key ? mod + key : undefined);
      }
      group();
    }
    if (editable) {
      if (view && state) {
        if (undoDepth(state)) add('undo', t('undo'), Undo2, () => undo(view.state, view.dispatch), mod + 'Z');
        if (redoDepth(state))
          add('redo', t('redo'), Redo2, () => redo(view.state, view.dispatch), mac ? '⇧⌘Z' : 'Ctrl+Y');
      } else {
        if (document.queryCommandEnabled('undo'))
          add('undo', t('undo'), Undo2, () => document.execCommand('undo'), mod + 'Z');
        if (document.queryCommandEnabled('redo'))
          add('redo', t('redo'), Redo2, () => document.execCommand('redo'), mac ? '⇧⌘Z' : 'Ctrl+Y');
      }
    }
    if (items.at(-1)?.kind === 'separator') items.pop();
    if (!items.length) return;
    event.preventDefault();
    globalMenu?.claim();
    const anchor =
      key || (!event.clientX && !event.clientY)
        ? (source && sourceAnchor(source, to)) || range?.getBoundingClientRect() || node.getBoundingClientRect()
        : undefined;
    // Leave a single-line selection readable above the pointer menu.
    const x = anchor?.left ?? (event as MouseEvent).clientX;
    const y = anchor?.bottom ?? (event as MouseEvent).clientY;
    const line = range && Array.from(range.getClientRects()).find((r) => r.top <= y && r.bottom >= y);
    setMenu({
      cell: cellPosition,
      focusContainer: !anchor,
      x,
      y: Math.min(y + 28, line?.bottom ?? y) + 5,
      items,
    });
  }
  onMount(() => {
    node.addEventListener('contextmenu', open);
    node.addEventListener('keydown', open);
    onCleanup(() => {
      node.removeEventListener('contextmenu', open);
      node.removeEventListener('keydown', open);
    });
  });
  return (
    <>
      <Show when={menu()} keyed>
        {(m) => (
          <FloatingContextMenu
            {...m}
            ariaLabel={t('body')}
            focusAnchor={node}
            width={222}
            contextMenuKind="docs-editor"
            restoreFocusOnEscape
            restoreFocusOnTab
            onDismiss={close}
          />
        )}
      </Show>
      <Show when={hint()}>
        <div class="docs-clip-hint" role="status">
          {hint()}
        </div>
      </Show>
    </>
  );
}
