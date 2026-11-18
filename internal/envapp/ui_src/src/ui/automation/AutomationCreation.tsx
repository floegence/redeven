import { createEffect, createMemo, createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { Button, Dialog, DialogPlacementProvider, SurfaceAnchoredLayer } from '@floegence/floe-webapp-core/ui';
import { ArrowUp, Check, GitCompareArrows, Layers, ListChecks, ScanLine, Workflow } from 'lucide-solid';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import type { RedevenLocale } from '../i18n';
import { readUIStorageJSON, writeUIStorageJSON } from '../services/uiStorage';
import { automationCreationMessages, templateIDs, type TemplateID } from './automationCreationMessages';
import './automation-creation.css';

type PromptDraft = { text: string; aliases: Record<string, string[]> };
type Notebook = { selected: TemplateID; drafts: Partial<Record<TemplateID, PromptDraft>> };
const icons = { single: Workflow, batch: Layers, refine: ListChecks, compare: GitCompareArrows, track: ScanLine };
const slots = (text: string) => [...text.matchAll(/\[([^\]\n[]*)\]/gu)].map(match => ({ start: match.index!, end: match.index! + match[0].length, value: match[1] }));

export function AutomationCreation(props: {
  open: boolean; onOpenChange: (open: boolean) => void; locale: RedevenLocale; storageKey: string; disabled: boolean;
  closeLabel: string; onGenerate: (text: string) => void;
}) {
  const copy = () => automationCreationMessages[props.locale];
  const key = `${props.storageKey}:automation-prompts`;
  const [book, setBook] = createSignal(readUIStorageJSON<Notebook>(key, { selected: 'single', drafts: {} }));
  const selected = () => book().selected;
  const recipe = createMemo(() => {
    const source = copy().recipes[selected()][1];
    const groups = slots(source).map(slot => slot.value.split('|'));
    return { text: source.replace(/\[([^\]\n[]+)\]/gu, (_, choices: string) => `[${choices.split('|')[0]}]`), groups };
  });
  const document = createMemo<PromptDraft>(() => book().drafts[selected()] ?? { text: recipe().text, aliases: {} });
  const save = (next: Notebook) => { setBook(next); writeUIStorageJSON(key, next); };
  const [active, setActive] = createSignal<number>();
  const [option, setOption] = createSignal(-1);
  const [anchor, setAnchor] = createSignal<HTMLElement>();
  const hintID = createUniqueId(), menuID = createUniqueId();
  let editor: HTMLTextAreaElement | undefined, mirror: HTMLDivElement | undefined, surface: HTMLDivElement | undefined;
  const segments = createMemo(() => {
    const { text, aliases } = document();
    let cursor = 0;
    const parts: { text: string; start: number; choices?: string[] }[] = [];
    for (const slot of slots(text)) {
      const choices = recipe().groups.find(group => group.includes(slot.value)) ?? aliases[slot.value];
      if (!Array.isArray(choices)) continue;
      parts.push({ text: text.slice(cursor, slot.start), start: cursor }, { text: text.slice(slot.start, slot.end), start: slot.start, choices });
      cursor = slot.end;
    }
    return [...parts, { text: text.slice(cursor), start: cursor }];
  });
  const field = () => segments().find(part => part.choices && part.start === active());
  const close = () => { setActive(undefined); setOption(-1); };
  function updateText(text: string) {
    const previous = document();
    const aliases = { ...previous.aliases };
    const caret = editor?.selectionStart ?? 0;
    const changed = slots(text).find(slot => slot.start < caret && caret < slot.end);
    const prior = changed && segments().find(part => part.choices && part.start === changed.start);
    if (changed && prior?.choices && previous.text.slice(changed.start + prior.text.length) === text.slice(changed.end)) aliases[changed.value] = prior.choices;
    save({ ...book(), drafts: { ...book().drafts, [selected()]: { text, aliases } } });
    close();
  }
  function openAtCaret() {
    if (!editor || !surface || !mirror || editor.selectionStart !== editor.selectionEnd) return;
    const caret = editor.selectionStart;
    const part = segments().find(item => item.choices && caret >= item.start && caret < item.start + item.text.length);
    if (!part) { close(); return; }
    const mark = mirror.querySelector<HTMLElement>(`[data-slot="${part.start}"]`);
    if (!mark) return;
    setAnchor(mark);
    setOption(-1); setActive(part.start);
    editor.setSelectionRange(part.start + 1, part.start + part.text.length - 1);
  }
  function choose(value: string) {
    const part = field();
    if (!editor || !part || editor.value !== document().text) return;
    editor.focus(); editor.setSelectionRange(part.start + 1, part.start + part.text.length - 1);
    // insertText keeps a suggestion replacement in the native textarea undo history.
    if (!editor.ownerDocument.execCommand('insertText', false, value)) {
      editor.setRangeText(value, editor.selectionStart, editor.selectionEnd, 'end'); updateText(editor.value);
    }
    close();
  }
  function pick(template: TemplateID) { close(); save({ ...book(), selected: template }); }
  function send() {
    if (!document().text.trim() || props.disabled) return;
    props.onGenerate(document().text);
    close();
  }
  createEffect(() => {
    if (!props.open || active() === undefined) { if (!props.open) close(); return; }
    const outside = (event: PointerEvent) => { if (!surface?.contains(event.target as Node) && !editor?.ownerDocument.getElementById(menuID)?.contains(event.target as Node)) close(); };
    window.addEventListener('pointerdown', outside, true);
    onCleanup(() => window.removeEventListener('pointerdown', outside, true));
  });
  return <DialogPlacementProvider mode="global" globalZIndex={ENV_APP_FLOATING_LAYER.productModal}>
    <Dialog open={props.open} onOpenChange={props.onOpenChange} title={copy().templates} closeLabel={props.closeLabel} escapeKeyPhase="bubble"
      class="automation-prompt-dialog" contentClass="automation-prompt-body" footer={<Button size="sm" disabled={props.disabled || !document().text.trim()} onClick={send}><ArrowUp size={15} />{copy().send}</Button>}>
      <div class="automation-template-strip" role="group" aria-label={copy().templates}>
        <For each={templateIDs}>{id => { const Icon = icons[id]; return <button type="button" aria-pressed={id === selected()} onClick={() => pick(id)}><Icon size={15} />{copy().recipes[id][0]}</button>; }}</For>
      </div>
      <div ref={surface} class="automation-prompt-surface">
        <div class="automation-prompt-paper" data-floe-input-surface>
          <div ref={mirror} class="automation-prompt-mirror" aria-hidden="true"><For each={segments()}>{part => part.choices
            ? <mark data-slot={part.start} data-active={part.start === active()}>{part.text}</mark> : part.text}</For>{'\u200b'}</div>
          <textarea ref={editor} class="automation-prompt-input" aria-label={copy().prompt} aria-describedby={hintID}
            aria-controls={field() ? menuID : undefined} aria-activedescendant={field() && option() >= 0 ? `${menuID}-${option()}` : undefined}
            spellcheck={false} value={document().text} onInput={event => updateText(event.currentTarget.value)}
            onScroll={event => { if (mirror) mirror.scrollTop = event.currentTarget.scrollTop; close(); }}
            onClick={event => { if (event.detail === 1) openAtCaret(); }} onBlur={close}
            onKeyDown={event => {
              if (event.isComposing) return;
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); send(); return; }
              if (event.altKey && event.key === 'ArrowDown') { event.preventDefault(); openAtCaret(); return; }
              const choices = field()?.choices;
              if (!choices) return;
              if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
              else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOption(index => (index + (event.key === 'ArrowDown' ? 1 : index < 0 ? 0 : -1) + choices.length) % choices.length); }
              else if (event.key === 'Enter' && option() >= 0) { event.preventDefault(); choose(choices[option()]); }
              else close();
            }} />
        </div>
        <Show when={field()}>{part => <SurfaceAnchoredLayer anchor={anchor()} align="start" gap={5} onAnchorDisconnect={close} style={{ 'z-index': ENV_APP_FLOATING_LAYER.productModal + 1 }}><div class="automation-prompt-options" role="listbox" id={menuID} aria-label={copy().suggestions}>
          <For each={part().choices}>{(value, index) => <button type="button" role="option" id={`${menuID}-${index()}`} tabindex="-1" aria-selected={option() === index()}
            onPointerDown={event => event.preventDefault()} onClick={() => choose(value)}>{value}<Show when={part().text === `[${value}]`}><Check size={14} /></Show></button>}</For>
        </div></SurfaceAnchoredLayer>}</Show>
      </div>
      <span class="sr-only" id={hintID}>{copy().accessibleHint}</span>
    </Dialog>
  </DialogPlacementProvider>;
}
