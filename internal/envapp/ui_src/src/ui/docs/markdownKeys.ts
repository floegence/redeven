import { codeBlockSchema } from '@milkdown/kit/preset/commonmark';
import { liftListItem } from '@milkdown/kit/prose/schema-list';
import { exitCode, lift } from '@milkdown/kit/prose/commands';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { Ctx } from '@milkdown/kit/ctx';
import { parserCtx } from '@milkdown/kit/core';

// CommonMark's info string can contain more than a language. Retain the
// remaining mdast metadata when the user changes the contents of a fence.
export function keepFenceInfo(ctx: Ctx) {
  ctx.update(codeBlockSchema.key, (original) => (context) => {
    const code = original(context);
    return {
      ...code,
      attrs: { ...code.attrs, meta: { default: '', validate: 'string' } },
      parseMarkdown: {
        ...code.parseMarkdown,
        runner(state, node, type) {
          if (!node.meta) return code.parseMarkdown.runner(state, node, type);
          state.openNode(type, { language: node.lang ?? '', meta: node.meta });
          if (node.value) state.addText(String(node.value));
          state.closeNode();
        },
      },
      toMarkdown: {
        ...code.toMarkdown,
        runner(state, node) {
          state.addNode('code', undefined, node.textContent, {
            lang: node.attrs.language,
            meta: node.attrs.meta || undefined,
          });
        },
      },
    };
  });
}

export function markdownKey(ctx: Ctx, view: EditorView, event: KeyboardEvent) {
  if (!view.editable || view.composing || event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey)
    return false;
  const { state, dispatch } = view;
  const { selection, schema } = state;
  if (!selection.empty || !(selection instanceof TextSelection)) return false;
  const { $from } = selection;
  const block = $from.parent;
  if (event.ctrlKey || event.metaKey) return event.key === 'Enter' && exitCode(state, dispatch);
  if (block.type !== schema.nodes.paragraph) return false;
  if (
    !block.content.size &&
    $from.node(-1).type === schema.nodes.list_item &&
    ['Enter', 'Backspace'].includes(event.key)
  ) {
    // Backspace normally joins the previous item's content, leaving a loose
    // paragraph inside it. Lift only the empty block, one level per key.
    if ($from.index(-1) > 0) return lift(state, dispatch);
    if ($from.node(-1).childCount === 1) return liftListItem(schema.nodes.list_item)(state, dispatch);
  }
  if (
    event.key !== 'Enter' ||
    $from.parentOffset !== block.content.size ||
    block.childCount !== 1 ||
    !block.firstChild?.isText ||
    block.firstChild.marks.length ||
    !/^ {0,3}(?:`{3,}|~{3,})/.test(block.textContent)
  )
    return false;
  // Delegate both the fence grammar and the language to the document parser.
  const parsed = ctx.get(parserCtx)(block.textContent)?.firstChild;
  if (parsed?.type !== schema.nodes.code_block || parsed.content.size) return false;
  if (!$from.node(-1).canReplaceWith($from.index(-1), $from.index(-1) + 1, parsed.type)) return false;
  const start = $from.before();
  const tr = state.tr.replaceWith(start, $from.after(), parsed);
  dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 1)).scrollIntoView());
  return true;
}
