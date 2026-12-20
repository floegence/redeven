import { createSignal, onCleanup, For, Show } from 'solid-js';
import { Braces, CornerDownLeft } from 'lucide-solid';
import { calculationWorker } from './sheetPreview';
import { includesCell } from './gridRules';
import type { Cell } from './gridGeometry';
import type { FormulaResult } from './formulaHelp';
import type { Label } from './workspace';
import { colors } from './SheetFormats';
const inks = [1, 3, 6, 5, 7, 2, 4].map((i) => colors[i]);
// Keep autocomplete off the render thread and independent of recalculation.
// A late answer must never replace a new selection, editor, or composition.
export function formulaAssist(
  editor: () => HTMLElement,
  sheet: () => string,
  write: (value: string, node: HTMLInputElement) => void,
  t: (k: Label) => string,
) {
  const [help, setHelp] = createSignal<FormulaResult>(),
    [selected, pick] = createSignal(0),
    [place, setPlace] = createSignal({ left: '0px', top: '0px' });
  let worker: Worker | undefined,
    serial = 0,
    node: HTMLInputElement | undefined,
    value = '',
    cursor = 0;
  function close() {
    serial++;
    node = undefined;
    setHelp();
    pick(0);
  }
  function valid() {
    return (
      node &&
      node === document.activeElement &&
      node.value === value &&
      node.selectionStart === cursor &&
      node.selectionEnd === cursor
    );
  }
  function inspect(input: HTMLInputElement) {
    if (input !== document.activeElement) return;
    if (!input.value.startsWith('=') || input.selectionStart !== input.selectionEnd) {
      close();
      return;
    }
    if (valid()) return;
    close();
    node = input;
    value = input.value;
    cursor = input.selectionStart ?? value.length;
    const bounds = editor().getBoundingClientRect(),
      at = input.getBoundingClientRect();
    const left = Math.max(6, Math.min(bounds.width - 264, at.left - bounds.left));
    const below = at.bottom - bounds.top + 5,
      above = bounds.bottom - at.bottom < 235 && at.top - bounds.top > 234;
    setPlace({
      left: left + 'px',
      top: (above ? at.top - bounds.top - 6 : below) + 'px',
      ...(above ? { transform: 'translateY(-100%)' } : {}),
    });
    try {
      if (!worker) {
        worker = calculationWorker();
        worker.onerror = () => {
          worker?.terminate();
          worker = undefined;
          close();
        };
        worker.onmessage = ({ data }: { data: { sequence: number; help?: FormulaResult } }) => {
          if (data.sequence === serial && valid()) setHelp(data.help);
        };
      }
      worker.postMessage({ sequence: serial, helper: { formula: value, cursor, sheet: sheet() } });
    } catch {
      close();
    }
  }
  onCleanup(() => worker?.terminate());
  function accept(index: number) {
    const h = help(),
      target = node,
      name = h?.choices[index];
    if (!target || !name || !h || !valid()) return;
    const rest = value.slice(cursor).replace(/^[A-Za-z0-9_.]*/, ''),
      before = value.slice(0, cursor - h.prefix.length) + name + '(';
    const next = before + rest.replace(/^[(]/, '');
    write(next, target);
    target.setSelectionRange(before.length, before.length);
    inspect(target);
  }
  function handle(e: KeyboardEvent) {
    const n = help()?.choices.length;
    if (!valid() || !n || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        pick((selected() + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
        editor().querySelectorAll('.sheets-functions [role=option]')[selected()]?.scrollIntoView({ block: 'nearest' });
        break;
      case 'Enter':
      case 'Tab':
        accept(selected());
        break;
      case 'Escape':
        close();
        break;
      default:
        return false;
    }
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  function highlight(p: Cell) {
    const i = help()?.ranges.findIndex((r) => includesCell(r.rect, p)) ?? -1;
    if (i < 0) return;
    const r = help()!.ranges[i].rect;
    return {
      '--ref': inks[i % inks.length],
      '--ref-width': [p.y === r.top, p.x === r.right, p.y === r.bottom, p.x === r.left]
        .map((edge) => (edge ? '2px' : '0'))
        .join(' '),
    };
  }
  const ui = () => (
    <Show when={help()}>
      {(h) => (
        <>
          <Show when={h().choices.length}>
            <div class="sheets-functions" style={place()} role="listbox" aria-label={t('sheetFunctions')}>
              <For each={h().choices}>
                {(name, i) => (
                  <button
                    type="button"
                    role="option"
                    tabindex="-1"
                    aria-selected={selected() === i()}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => accept(i())}
                  >
                    <Braces size={14} />
                    <strong>{name}</strong>
                    <Show when={selected() === i()}>
                      <CornerDownLeft size={13} />
                    </Show>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </>
      )}
    </Show>
  );
  const hints = () => (
    <Show when={help()}>
      {(h) => (
        <div class="sheets-fn-hints">
          <Show when={h().argument}>
            {(a) => (
              <small>
                {a()[0]} · {t('sheetArgument')} {a()[1]}
              </small>
            )}
          </Show>
          <For each={h().ranges.slice(0, 5)}>{(r, i) => <b style={{ '--ref': inks[i()] }}>{r.name}</b>}</For>
        </div>
      )}
    </Show>
  );
  const completing = () => !!help()?.choices.length;
  return { inspect, handle, close, highlight, completing, ui, hints };
}
