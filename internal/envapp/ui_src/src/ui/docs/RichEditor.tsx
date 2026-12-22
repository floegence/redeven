import { imageDrop } from './imageDrop';
import { alignActions, appendOnTab, runTable, tableActions, tableState } from './tableTools';
import { keepFenceInfo, markdownKey } from './markdownKeys';
import { BlockMenu, type BlockStyle } from './BlockMenu';
import { ActionStrip, type ToolAction } from './ActionStrip';
import {
  Editor,
  defaultValueCtx,
  documentSerializerCtx,
  markdownSourceKey,
  editorViewCtx,
  editorViewOptionsCtx,
  parserCtx,
  preserveSourceCtx,
  rootCtx,
  remarkCtx,
} from '@milkdown/kit/core';
import {
  commonmark,
  createCodeBlockCommand,
  insertImageCommand,
  toggleBlockquoteCommand,
  toggleBulletListCommand,
  toggleEmphasisCommand,
  toggleOrderedListCommand,
  toggleStrongCommand,
  turnIntoTextCommand,
  wrapInHeadingCommand,
} from '@milkdown/kit/preset/commonmark';
import { gfm, insertTableCommand, taskCheckboxPlugin, toggleTaskListCommand } from '@milkdown/kit/preset/gfm';
import { history, redoCommand, undoCommand } from '@milkdown/kit/plugin/history';
import { clipboard } from '@milkdown/kit/plugin/clipboard';
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener';
import { callCommand, getMarkdown, replaceAll, setMarkdown } from '@milkdown/kit/utils';
import { TextSelection } from '@milkdown/kit/prose/state';
import { Slice } from '@milkdown/kit/prose/model';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { EditorView } from '@milkdown/kit/prose/view';
import '@milkdown/kit/prose/view/style/prosemirror.css';
import '@milkdown/kit/prose/tables/style/tables.css';
import {
  AtSign,
  Bold,
  CodeXml,
  Heading2,
  ImagePlus,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Pilcrow,
  Quote,
  Redo2,
  Table2,
  Undo2,
} from 'lucide-solid';
import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { internalLink, linkID, mentionKey, mentionBoundary, type InsertLink } from './References';
import { highlightEditor } from './search';
import { richSurface, type TextSurface } from './textSurface';
import type { RichCommand } from './structure';
import { bytes } from './documentText';
import { boardID, maxLiveCards, maxLiveBooks, parseSheetLink, type SheetLink } from './sheetLinks';
import { limit, type DocsWorkspace, type EditTarget, type Span, type Label } from './workspace';

import LiveSheets from './LiveSheets';
export function RichEditor(props: {
  workspace: DocsWorkspace;
  visible: boolean;
  initial: string;
  markdown: () => string;
  surface: (s?: TextSurface) => void;
  query: string;
  reveal?: object;
  open: (id: string, target?: SheetLink) => void;
  mention: (insert: InsertLink) => void;
  editable: boolean;
  label: (key: Label) => string;
  redi?: () => void;
  comment?: () => void;
  change: (markdown: string, heading: () => string) => void;
  bind: (
    capture?: (whole?: boolean, range?: Span) => EditTarget,
    commands?: RichCommand,
    jump?: (heading: HTMLElement) => void,
  ) => void;
  failure: (key: Label) => void;
  fallback: () => void;
}) {
  let root!: HTMLDivElement;
  let image!: HTMLInputElement;
  let destroyed = false;
  let receiving = false;
  const [view, setView] = createSignal<EditorView>();
  const [active, setActive] = createSignal<string[]>([]);
  const [empty, setEmpty] = createSignal(!props.initial);
  let revealed: object | undefined;
  const [stamp, setStamp] = createSignal(0);
  const [mounts, setMounts] = createSignal<HTMLElement[]>([]);
  let scheduled = false;
  function syncCards() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (destroyed || !root) return;
      const books = new Set<string>(),
        next: HTMLElement[] = [];
      let dashboards = 0;
      for (const node of root.querySelectorAll<HTMLElement>('.sheet-live-mount')) {
        const target = node.dataset.target ?? '';
        const dashboard = boardID(target);
        const link = parseSheetLink(target) ?? (dashboard ? { id: dashboard } : undefined);
        if (!link) continue;
        const limited =
          (!!dashboard && dashboards >= maxLiveBooks) ||
          next.length >= maxLiveCards ||
          (!books.has(link.id) && books.size >= maxLiveBooks);
        if (limited) node.dataset.limit = props.label('sheetLiveLimit');
        else {
          delete node.dataset.limit;
          if (dashboard) dashboards++;
          books.add(link.id);
          next.push(node);
        }
      }
      setMounts(next);
    });
  }
  createEffect(() => {
    const v = view(),
      term = props.query,
      request = props.reveal;
    stamp();
    if (!v || !term) return;
    let release: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      release = highlightEditor(root, term, !!request && request !== revealed);
      revealed = request;
    }, 120);
    onCleanup(() => {
      window.clearTimeout(timer);
      release?.();
    });
  });
  function mention(v: EditorView, event?: KeyboardEvent | InputEvent) {
    if (!props.editable || v.composing || (event && !mentionKey(event))) return false;
    const { doc, selection, schema } = v.state;
    const { $from, from, to } = selection;
    if (
      !selection.empty ||
      !$from.parent.isTextblock ||
      $from.parent.type.spec.code ||
      $from.marks().some((mark) => mark.type.spec.code || mark.type === schema.marks.link) ||
      (event && !mentionBoundary($from.parent.textBetween(0, $from.parentOffset)))
    )
      return false;
    event?.preventDefault();
    props.mention((title, id) => {
      if (destroyed || !props.editable || v.state.doc !== doc) return;
      const tr = v.state.tr;
      if (title && id) {
        const mark = schema.marks.link.create({ href: internalLink(id) });
        tr.replaceWith(from, to, schema.text(title, [mark]));
        tr.setSelection(TextSelection.create(tr.doc, from + title.length));
        tr.removeStoredMark(mark);
      } else tr.insertText('@', from, to);
      v.dispatch(tr.scrollIntoView());
      v.focus();
    });
    return true;
  }
  let menuCell: { doc: EditorView['state']['doc']; pos: number } | undefined;
  const images = imageDrop(
    addImage,
    () => props.failure('imageLimit'),
    (doc) => {
      const v = view();
      if (!v) return false;
      const markdown = editor.ctx.get(documentSerializerCtx)(doc, markdownSourceKey.getState(v.state));
      if (bytes(markdown) <= limit) return true;
      props.failure('large');
      return false;
    },
  );
  const editor = Editor.make()
    .config((ctx) => {
      keepFenceInfo(ctx);
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, props.initial);
      ctx.set(preserveSourceCtx, true);
      ctx.set(editorViewOptionsCtx, {
        editable: () => props.editable,
        decorations(state) {
          const target = menuCell?.doc === state.doc ? menuCell : undefined;
          if ((!target && !state.selection.empty) || !props.editable) return null;
          const $from = target ? state.doc.resolve(target.pos) : state.selection.$from;
          for (let depth = $from.depth; depth > 0; depth--) {
            const role = $from.node(depth).type.spec.tableRole;
            if (role === 'cell' || role === 'header_cell')
              return DecorationSet.create(state.doc, [
                Decoration.node($from.before(depth), $from.after(depth), {
                  class: target ? 'docs-menu-cell' : 'docs-current-cell',
                }),
              ]);
          }
          return null;
        },
        handleKeyDown: (v, e) => mention(v, e) || markdownKey(ctx, v, e) || appendOnTab(ctx, v, e),
        handleDOMEvents: { ...images.events, beforeinput: (v, e) => mention(v, e as InputEvent) },
        attributes: () => ({
          tabindex: '0',
          'aria-label': props.label('body'),
          'aria-multiline': 'true',
          'aria-readonly': String(!props.editable),
        }),
        // A shared document must never issue an authenticated request to a URL
        // supplied by its author. Only bounded, inline raster images are rendered.
        nodeViews: {
          image(node) {
            const src = String(node.attrs.src);
            if (/^data:image[/](?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(src)) {
              const dom = document.createElement('img');
              dom.src = src;
              dom.alt = node.attrs.alt;
              if (node.attrs.title) dom.title = node.attrs.title;
              return { dom };
            }
            const dom = document.createElement('span');
            dom.className = 'docs-image-ref';
            dom.textContent = node.attrs.alt || props.label('insertImage');
            return { dom };
          },
        },
        markViews: {
          link(mark) {
            const dom = document.createElement('a');
            const href = String(mark.attrs.href);
            const target = parseSheetLink(href);
            const dashboard = boardID(href);
            const id = target?.id ?? dashboard ?? linkID(href);
            if (id) {
              dom.className = 'docs-internal-link';
              dom.setAttribute('role', 'link');
              dom.tabIndex = 0;
              dom.onclick = (e) => {
                e.preventDefault();
                props.open(id, target);
              };
              dom.onkeydown = (e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  props.open(id, target);
                }
              };
            } else if (/^#member[/][0-9a-f]{20}$/.test(href)) {
              dom.className = 'docs-person-ref';
            } else if (/^https?:[/][/]/i.test(href)) {
              dom.href = href;
              dom.rel = 'noreferrer noopener';
              dom.target = '_blank';
            }
            if (target || dashboard) {
              // Only the link label is editable and serializable. The viewer-specific
              // projection is a sibling outside ProseMirror's content DOM.
              const wrapper = document.createElement('span'),
                mount = document.createElement('span');
              mount.className = 'sheet-live-mount';
              mount.contentEditable = 'false';
              mount.dataset.target = href;
              wrapper.append(dom, mount);
              syncCards();
              return {
                dom: wrapper,
                contentDOM: dom,
                ignoreMutation: (m: { target: Node }) => mount.contains(m.target),
                destroy: syncCards,
              };
            }
            return { dom, contentDOM: dom };
          },
        },
      });
      ctx.get(listenerCtx).stateUpdated((ctx, state, previous) => {
        if (destroyed) return;
        const { $from } = state.selection;
        setActive([
          ...($from.parent.type.name === 'heading' ? ['heading' + $from.parent.attrs.level] : []),
          ...$from.marks().map((mark) => mark.type.name),
          ...Array.from({ length: $from.depth }, (_, i) => $from.node(i + 1).type.name),
        ]);
        if (state.doc !== previous.doc) {
          setStamp((n) => n + 1);
          setEmpty(
            state.doc.childCount === 1 &&
              state.doc.firstChild?.type.name === 'paragraph' &&
              !state.doc.firstChild.content.size,
          );
          if (!receiving)
            props.change(getMarkdown()(ctx), () => {
              // Reuse the parsed document on the interactive typing path.
              for (let i = 0; i < state.doc.childCount; i++) {
                const block = state.doc.child(i);
                if (block.type.name === 'heading' && block.textContent.trim()) return block.textContent;
              }
              return '';
            });
        }
      });
    })
    .use(commonmark)
    .use(gfm)
    .use(taskCheckboxPlugin)
    .use(history)
    .use(clipboard)
    .use(listener);
  function capture(whole = false, range?: Span): EditTarget {
    const v = view()!;
    const { doc, selection } = v.state;
    const from = range?.start ?? selection.from,
      to = range?.end ?? selection.to;
    return {
      range: whole || from === to ? undefined : { start: from, end: to },
      selection: whole || from === to ? undefined : editor.action(getMarkdown({ from, to })),
      // A slice starting inside a heading or list acquires Markdown delimiters.
      // Quote the visible prose while keeping the exact markup for review.
      excerpt: whole || from === to ? undefined : doc.textBetween(from, to, '\n', (node) => node.attrs.alt || ''),
      replace(markdown) {
        if (destroyed || v.state.doc !== doc || !props.editable) return false;
        if (whole || from === to) editor.action(replaceAll(markdown));
        else
          editor.action((ctx) => {
            const parsed = ctx.get(parserCtx)(markdown);
            if (!parsed) throw new Error('Invalid suggestion');
            v.dispatch(v.state.tr.replaceRange(from, to, Slice.maxOpen(parsed.content)).scrollIntoView());
          });
        v.focus();
        return true;
      },
    };
  }
  onMount(() => {
    void editor
      .create()
      .then(() => {
        if (destroyed) {
          void editor.destroy();
          return;
        }
        setView(editor.action((ctx) => ctx.get(editorViewCtx)));
        const v = view()!;
        props.surface({
          previewCell(pos) {
            if (destroyed || v.isDestroyed) return;
            menuCell = pos === undefined ? undefined : { doc: v.state.doc, pos };
            v.updateState(v.state);
          },
          table: (key) => runTable(editor.ctx, v, key),
          ...richSurface(
            v,
            props.markdown,
            (_before, after) => {
              if (destroyed || v.composing) return false;
              receiving = true;
              try {
                return editor.action(
                  setMarkdown(after, { addToHistory: false, origin: 'remote', deferWhileComposing: false }),
                );
              } finally {
                receiving = false;
              }
            },
            (source) => editor.action((ctx) => ctx.get(remarkCtx).parse(source)),
          ),
        });
        props.bind(
          capture,
          () => {
            const v = view()!;
            const { doc, selection } = v.state;
            if (
              v.composing ||
              !selection.empty ||
              selection.$from.parent.type.name !== 'paragraph' ||
              selection.$from.parent.content.size
            )
              return;
            return (key) => {
              if (destroyed || !props.editable || doc !== v.state.doc || !selection.eq(v.state.selection)) return;
              v.focus();
              if (key === 'literalSlash') v.dispatch(v.state.tr.insertText('/'));
              else format(key);
            };
          },
          (node) => {
            const v = view();
            if (!v || destroyed || v.composing || !v.dom.contains(node)) return;
            const pos = v.posAtDOM(node, 0);
            v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, pos)));
            v.focus();
          },
        );
      })
      .catch(() => {
        if (!destroyed) props.fallback();
      });
  });
  createEffect(() => {
    const v = view(),
      editable = props.editable;
    props.label('body');
    if (v) v.setProps({ editable: () => editable });
  });
  onCleanup(() => {
    images.clear();
    destroyed = true;
    props.bind();
    props.surface();
    if (view()) void editor.destroy();
  });
  function addImage(file?: File, at?: number) {
    const v = view();
    if (!file || !v || !props.editable) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size >= 256 * 1024) {
      props.failure('imageLimit');
      return;
    }
    const state = v.state;
    const reader = new FileReader();
    reader.onload = () => {
      if (destroyed || !props.editable || v.state !== state) return;
      const src = String(reader.result);
      if (src.length + bytes(editor.action(getMarkdown())) + file.name.length + 12 > limit) {
        props.failure('large');
        return;
      }
      if (at === undefined) editor.action(callCommand(insertImageCommand.key, { src, alt: file.name }));
      else {
        const { paragraph, image } = state.schema.nodes;
        const block = paragraph.create(null, image.create({ src, alt: file.name }));
        const tr = state.tr.insert(at, block);
        v.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView());
      }
      v.focus();
    };
    reader.onerror = () => props.failure('imageLimit');
    reader.readAsDataURL(file);
  }
  const tools: Array<[Label, typeof Bold, () => unknown, string?]> = [
    ['undo', Undo2, () => editor.action(callCommand(undoCommand.key))],
    ['redo', Redo2, () => editor.action(callCommand(redoCommand.key))],
    ['plain', Pilcrow, () => editor.action(callCommand(turnIntoTextCommand.key))],
    ['heading', Heading2, () => editor.action(callCommand(wrapInHeadingCommand.key, 2)), 'heading2'],
    ['bold', Bold, () => editor.action(callCommand(toggleStrongCommand.key)), 'strong'],
    ['italic', Italic, () => editor.action(callCommand(toggleEmphasisCommand.key)), 'emphasis'],
    ['list', List, () => editor.action(callCommand(toggleBulletListCommand.key)), 'bullet_list'],
    ['numbers', ListOrdered, () => editor.action(callCommand(toggleOrderedListCommand.key)), 'ordered_list'],
    ['tasks', ListChecks, () => editor.action(callCommand(toggleTaskListCommand.key))],
    ['quote', Quote, () => editor.action(callCommand(toggleBlockquoteCommand.key)), 'blockquote'],
    ['codeBlock', CodeXml, () => editor.action(callCommand(createCodeBlockCommand.key)), 'code_block'],
    ['table', Table2, () => editor.action(callCommand(insertTableCommand.key, { row: 3, col: 3 }))],
    ['mention', AtSign, () => view() && mention(view()!)],
    ['insertImage', ImagePlus, () => image.click()],
  ];
  function format(key: BlockStyle | 'table' | 'codeBlock') {
    if (key === 'heading1' || key === 'heading2' || key === 'heading3') {
      editor.action(callCommand(wrapInHeadingCommand.key, Number(key.at(-1))));
    } else tools.find(([label]) => label === key)?.[2]();
  }
  const formatActions: ToolAction[] = tools.map(([label, Icon, execute, name]) => ({
    label,
    icon: () => <Icon size={16} />,
    group: ['plain', 'bold', 'list', 'table'].includes(label),
    pressed: name ? () => active().includes(name) : undefined,
    disabled: () => !view(),
    run: () => {
      const v = view();
      if (!v || !props.editable) return;
      v.focus();
      execute();
    },
  }));
  const table = () => {
    active();
    const v = view();
    return v && tableState(v.state);
  };
  const tableStrip: ToolAction[] = [
    ...formatActions.slice(0, 2),
    ...tableActions.map(([label, Icon]) => ({
      label,
      icon: () => <Icon />,
      group: label === 'rowBefore' || label === 'deleteRow',
      disabled: () => !table()?.can(label),
      run: () => runTable(editor.ctx, view()!, label),
    })),
    ...alignActions.map(([label, Icon, alignment]) => ({
      label,
      icon: () => <Icon size={16} />,
      group: label === 'sheetLeft',
      pressed: () => table()?.alignment === alignment,
      run: () => runTable(editor.ctx, view()!, label),
    })),
    ...formatActions.slice(4, 6),
    ...formatActions.slice(-2),
  ];
  return (
    <>
      <Show when={props.editable}>
        <div class="docs-format" role="group" aria-label={props.label('rich')}>
          <ActionStrip t={props.label} tools={table() ? tableStrip : formatActions} preserveSelection />
          <input
            type="file"
            hidden
            ref={image}
            accept="image/png,image/jpeg,image/webp"
            onChange={() => {
              addImage(image.files?.[0]);
              image.value = '';
            }}
          />
        </div>
      </Show>
      <Show when={props.visible && mounts().length > 0}>
        <LiveSheets w={props.workspace} t={props.label} nodes={mounts()} />
      </Show>
      <div class="docs-body" data-hint={empty() && props.editable ? props.label('write') : undefined} ref={root} />
      <Show keyed when={props.visible && props.editable && !props.workspace.remote() && view()}>
        {(v) => (
          <BlockMenu
            view={v}
            revision={stamp()}
            t={props.label}
            format={format}
            redi={props.redi}
            comment={props.comment}
          />
        )}
      </Show>
    </>
  );
}
