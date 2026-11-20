import { For, Show, createEffect, createSignal, createUniqueId, onCleanup } from 'solid-js';
import { useResizeObserver } from '@floegence/floe-webapp-core';
import { SurfaceFloatingLayer } from '@floegence/floe-webapp-core/ui';
import { FileText, Folder } from '@floegence/floe-webapp-core/icons';
import { textareaCaretPoint } from './textareaCaretPoint';

const kinds = ['file', 'directory'] as const;
type Kind = typeof kinds[number];
export type FlowerPathPicker = { labels: Record<Kind, string>; open: (kind: Kind, root: string, accept: (path: string) => void) => void };

export function createFlowerPathPickerMenu(options: {
  picker: () => FlowerPathPicker | undefined; scope: () => string | undefined; label: () => string; root: () => string;
  accept: (kind: Kind, path: string, cursor: number) => void;
}) {
  const id = `flower-path-picker-${createUniqueId()}`;
  const [trigger, setTrigger] = createSignal<{ editor: HTMLTextAreaElement; cursor: number; scope: string; position: { x: number; y: number } }>();
  const [picking, setPicking] = createSignal(false);
  const [active, setActive] = createSignal<Kind>();
  const visible = () => !!trigger() && !picking();
  const dismiss = () => setTrigger(undefined);
  const dismissMenu = () => { if (visible()) dismiss(); };
  createEffect(() => { const request = trigger(); if (request && options.scope() !== request.scope) dismiss(); });
  onCleanup(dismiss);
  function input(event: InputEvent & { currentTarget: HTMLTextAreaElement }) {
    dismiss();
    if (event.inputType !== 'insertText' || event.data !== '@' || event.isComposing || !options.picker()) return;
    const editor = event.currentTarget, cursor = editor.selectionStart, scope = options.scope();
    if (!scope || cursor !== editor.selectionEnd || editor.value[cursor - 1] !== '@') return;
    setActive(undefined); setPicking(false);
    setTrigger({ editor, cursor, scope, position: textareaCaretPoint(editor) });
  }
  function choose(kind: Kind) {
    const request = trigger(), picker = options.picker();
    if (!request || !picker || !visible() || request.scope !== options.scope()) return;
    setPicking(true);
    picker.open(kind, options.root(), path => {
      if (trigger() !== request || request.scope !== options.scope()) return;
      dismiss();
      if (path) options.accept(kind, path, request.cursor);
    });
  }
  function keydown(event: KeyboardEvent) {
    if (!visible()) return false;
    if (event.key === 'Escape') dismiss();
    else if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const current = active();
      setActive(current === undefined ? (event.key === 'ArrowDown' ? 'file' : 'directory') : current === 'file' ? 'directory' : 'file');
    } else if (event.key === 'Enter' && active()) choose(active()!);
    else { dismiss(); return false; }
    event.preventDefault(); event.stopPropagation(); return true;
  }
  createEffect(() => {
    if (!visible()) return;
    const outside = (event: PointerEvent) => { if (!(event.target instanceof Element && event.target.closest(`[id="${id}"]`))) dismiss(); };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', dismissMenu, true); window.addEventListener('resize', dismissMenu);
    onCleanup(() => { document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', dismissMenu, true); window.removeEventListener('resize', dismissMenu); });
  });
  return { id, visible, activeID: () => active() && `${id}-${active()}`, input, keydown, dismissMenu,
    selection(editor: HTMLTextAreaElement | HTMLInputElement) {
      const request = trigger();
      if (request && (request.cursor !== editor.selectionStart || request.cursor !== editor.selectionEnd)) dismissMenu();
    },
    render: () => <Show when={visible() && trigger()}>{request => {
      const [layer, setLayer] = createSignal<HTMLDivElement>();
      const size = useResizeObserver(layer);
      return <SurfaceFloatingLayer owner={request().editor} portalScope="viewport" layerRef={setLayer}
        position={{ x: request().position.x, y: request().position.y + 4 }} estimatedSize={size() ?? undefined} class="flower-composer-reference-layer">
        <div id={id} class="flower-path-picker-menu" data-floe-surface="floating" role="listbox" aria-label={options.label()}>
          <For each={kinds}>{kind => <button id={`${id}-${kind}`} type="button" role="option" tabIndex={-1} aria-selected={active() === kind}
            onPointerMove={() => setActive(kind)} onPointerDown={event => event.preventDefault()} onClick={() => choose(kind)}>
            {kind === 'file' ? <FileText size={14} aria-hidden="true"/> : <Folder size={14} aria-hidden="true"/>}
            <span>{options.picker()?.labels[kind]}</span>
          </button>}</For>
        </div>
      </SurfaceFloatingLayer>;
    }}</Show> };
}
