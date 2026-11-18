import { createMemo, createSignal, createUniqueId, For, onCleanup, onMount, Show } from 'solid-js';
import { Button, SurfaceAnchoredLayer } from '@floegence/floe-webapp-core/ui';
import { ArrowLeft, ArrowRight, ArrowUp, CalendarDays, Check, ChevronRight, Clock, FileText, FolderOpen, GitCompareArrows, Layers, LayoutList, ListChecks, ListOrdered, Play, RotateCcw, ScanLine, Workflow } from 'lucide-solid';
import { useI18n, type RedevenLocale } from '../i18n';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { readUIStorageJSON, writeUIStorageJSON } from '../services/uiStorage';
import { automationText } from './messages';
import { automationCreationMessages, templateIDs, type TemplateID } from './automationCreationMessages';
import { automationStudioMessages } from './automationStudioMessages';
import { dailyAt, editPrompt, instantiatePrompt, type PromptDraft, type PromptSlot } from './automationPromptDocument';
import './automation-creation.css';

type Notebook = { selected: TemplateID; drafts: Partial<Record<TemplateID, PromptDraft>> };
type PathPicker = (directory: string, accept: (path: string) => void) => void;
const icons = { single: Workflow, batch: Layers, refine: ListChecks, compare: GitCompareArrows, track: ScanLine };
const numbers = (pattern: string, n: string) => pattern.replace('{n}', n);

function SlotControls(props: {
  locale: RedevenLocale; slot: PromptSlot; value: string; confirm: string; apply: (value: string) => void;
  browse: (type: 'file' | 'directory') => void; hasFile: boolean; hasDirectory: boolean;
}) {
  const copy = () => automationStudioMessages[props.locale], t = (key: string) => automationText(props.locale, key);
  const [time, setTime] = createSignal(props.value.match(/\d{2}:\d{2}/)?.[0] ?? '09:00');
  const initialNumber = props.value.match(/\d+/)?.[0];
  const [minutes, setMinutes] = createSignal(initialNumber && props.value === numbers(copy().interval, initialNumber) ? initialNumber : '60');
  const [limit, setLimit] = createSignal(initialNumber ?? '4');
  const valid = (value: string) => Number.isSafeInteger(Number(value)) && Number(value) > 0;
  const apply = (value: string) => props.apply(value);
  return <>
    <Show when={props.slot.kind === 'schedule'}>
      <button class="automation-slot-action" type="button" onClick={() => apply(copy().manual)}><Play size={15}/>{copy().manual}</button>
      <form onSubmit={e => { e.preventDefault(); if (time()) apply(dailyAt(copy(), time())); }}>
        <label><CalendarDays size={15}/>{t('daily')}<input aria-label={t('time')} type="time" required value={time()} onInput={e => setTime(e.currentTarget.value)}/></label>
        <button type="submit" aria-label={`${props.confirm}: ${t('daily')}`} title={props.confirm}><Check size={15}/></button>
      </form>
      <form onSubmit={e => { e.preventDefault(); if (valid(minutes())) apply(numbers(copy().interval, minutes())); }}>
        <label><Clock size={15}/>{t('interval')}<input type="number" aria-label={t('minutes')} min="1" required value={minutes()} onInput={e => setMinutes(e.currentTarget.value)}/><small>{t('minutes')}</small></label>
        <button type="submit" aria-label={`${props.confirm}: ${t('interval')}`} title={props.confirm}><Check size={15}/></button>
      </form>
    </Show>
    <Show when={props.slot.kind === 'execution'}>
      <button class="automation-slot-action" type="button" onClick={() => apply(copy().serial)}><ListOrdered size={15}/>{copy().serial}</button>
      <form onSubmit={e => { e.preventDefault(); if (valid(limit())) apply(numbers(copy().parallel, limit())); }}>
        <label><Layers size={15}/>{t('concurrency')}<input type="number" min="1" required value={limit()} onInput={e => setLimit(e.currentTarget.value)}/></label>
        <button type="submit" aria-label={`${props.confirm}: ${t('concurrency')}`} title={props.confirm}><Check size={15}/></button>
      </form>
    </Show>
    <Show when={props.hasFile && (props.slot.kind === 'source' || props.slot.kind === 'file')}><button class="automation-slot-action" type="button" onClick={() => props.browse('file')}><FileText size={16}/>{copy().chooseFile}<ChevronRight size={14}/></button></Show>
    <Show when={props.hasDirectory && ['source', 'directory', 'output'].includes(props.slot.kind)}><button class="automation-slot-action" type="button" onClick={() => props.browse('directory')}><FolderOpen size={16}/>{copy().chooseDirectory}<ChevronRight size={14}/></button></Show>
  </>;
}

export function AutomationCreation(props: {
  locale: RedevenLocale; storageKey: string; libraryLabel: string; directory: string; disabled: boolean;
  selectFile?: PathPicker; selectDirectory?: (directory: string, accept: (path: string) => void, purpose: 'prompt') => void; onBack: () => void; onGenerate: (text: string) => void;
}) {
  const i18n = useI18n(), copy = () => automationCreationMessages[props.locale], studio = () => automationStudioMessages[props.locale];
  const key = `${props.storageKey}:automation-prompts`;
  const [book, setBook] = createSignal(readUIStorageJSON<Notebook>(key, { selected: 'single', drafts: {} }));
  const selected = () => book().selected, recipe = () => studio().recipes[selected()];
  const original = createMemo(() => instantiatePrompt(studio(), selected(), props.directory));
  const draft = createMemo(() => book().drafts[selected()] ?? original());
  const [active, setActive] = createSignal<{ slot: PromptSlot; anchor: HTMLElement }>();
  const hint = createUniqueId(), menu = createUniqueId();
  let editor!: HTMLTextAreaElement, mirror!: HTMLDivElement, heading!: HTMLHeadingElement, panel: HTMLDivElement | undefined;
  let generation = 0, override: PromptDraft | undefined;
  const history = new Map<string, PromptDraft>();
  const save = (next: Notebook) => { setBook(next); writeUIStorageJSON(key, next); };
  const close = () => { setActive(undefined); };
  const select = (id: TemplateID) => { if (id === selected()) return; generation++; close(); history.clear(); save({ ...book(), selected: id }); };
  const fragments = createMemo(() => {
    const { text, slots } = draft(); let end = 0;
    const result: { text: string; slot?: PromptSlot }[] = [];
    for (const slot of slots ?? []) { result.push({ text: text.slice(end, slot.start) }, { text: text.slice(slot.start, slot.end), slot }); end = slot.end; }
    return [...result, { text: text.slice(end) }];
  });
  function update(text: string, inputType?: string) {
    const before = draft(); history.set(before.text, before);
    if (history.size > 80) history.delete(history.keys().next().value!);
    const restored = inputType === 'historyUndo' || inputType === 'historyRedo' ? history.get(text) : undefined;
    save({ ...book(), drafts: { ...book().drafts, [selected()]: override ?? restored ?? editPrompt(before, text) } }); generation++; close();
  }
  function replace(start: number, end: number, value: string) {
    editor.focus({ preventScroll: true }); editor.setSelectionRange(start, end);
    if (!document.execCommand('insertText', false, value)) { editor.setRangeText(value, start, end, 'end'); update(editor.value); }
    close();
  }
  function openAtCaret() {
    generation++; close();
    if (editor.selectionStart !== editor.selectionEnd) return;
    const pos = editor.selectionStart, slot = draft().slots?.find(s => s.start <= pos && pos < s.end);
    if (!slot) return;
    editor.setSelectionRange(slot.start + 1, slot.end - 1);
    if (slot.kind === 'file' && !props.selectFile || ['directory', 'output'].includes(slot.kind) && !props.selectDirectory || slot.kind === 'source' && !props.selectDirectory && !props.selectFile) return;
    const anchor = mirror.querySelector<HTMLElement>(`[data-slot="${slot.start}"]`);
    if (anchor) setActive({ slot, anchor });
  }
  function browse(type: 'file' | 'directory') {
    const field = active()?.slot, previous = draft(), token = ++generation;
    if (!field) return;
    const value = previous.text.slice(field.start + 1, field.end - 1);
    const path = value.startsWith('/') ? (field.kind === 'file' || field.pathType === 'file' ? value.slice(0, value.lastIndexOf('/')) || '/' : value) : props.directory;
    editor.focus({ preventScroll: true });
    close();
    const accept = (result: string) => {
      if (generation !== token || draft() !== previous || props.disabled || !result) return;
      const updated = editPrompt(previous, previous.text.slice(0, field.start + 1) + result + previous.text.slice(field.end - 1));
      override = { ...updated, slots: updated.slots?.map(s => s.start === field.start ? { ...s, pathType: type } : s) };
      try { replace(field.start + 1, field.end - 1, result); } finally { override = undefined; }
    };
    if (type === 'file') props.selectFile?.(path, accept);
    else props.selectDirectory?.(path, accept, 'prompt');
  }
  function send() { if (draft().text.trim() && !props.disabled) props.onGenerate(draft().text); }
  onMount(() => {
    heading.focus({ preventScroll: true });
    const outside = (event: Event) => { if (active() && event.target !== editor && !panel?.contains(event.target as Node)) close(); };
    document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', outside, true);
    onCleanup(() => { generation++; document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', outside, true); });
  });
  return <section class="automation-studio" aria-label={copy().templates}>
    <header class="automation-studio-bar"><button type="button" onClick={props.onBack}><ArrowLeft size={16}/>{props.libraryLabel}</button><ChevronRight size={13}/><h1 ref={heading} tabindex="-1">{copy().templates}</h1></header>
    <div class="automation-studio-layout">
      <nav class="automation-template-library" aria-label={studio().library}>
        <h2><LayoutList size={15}/>{studio().library}</h2>
        <div><For each={templateIDs}>{id => { const Icon = icons[id]; return <button type="button" aria-pressed={selected() === id} onClick={() => select(id)}>
          <span class="automation-recipe-glyph" data-recipe={id}><Icon size={17}/></span><span>{studio().recipes[id][0]}</span><ChevronRight size={14}/>
        </button>; }}</For></div>
      </nav>
      <article class="automation-manuscript"><Show when={selected()} keyed>{id => {
        const Icon = icons[id];
        return <div class="automation-manuscript-inner">
          <header class="automation-recipe-heading"><span class="automation-recipe-glyph" data-recipe={id}><Icon size={23}/></span><h2>{recipe()[0]}</h2></header>
          <ol class="automation-recipe-stages"><For each={recipe()[1].split(' · ')}>{(stage, index) => <li><Show when={index() > 0}><ArrowRight size={12}/></Show>{stage}</li>}</For></ol>
          <div class="automation-writing-desk"><div class="automation-paper-heading"><label for={`${hint}-editor`}><FileText size={15}/>{copy().prompt}</label>
            <Show when={draft().text !== original().text}><button type="button" aria-label={`${automationText(props.locale, 'restore')}: ${recipe()[0]}`} title={`${automationText(props.locale, 'restore')}: ${recipe()[0]}`} onClick={() => { override = original(); try { replace(0, editor.value.length, override.text); } finally { override = undefined; } }}><RotateCcw size={14}/></button></Show></div>
            <div class="automation-prompt-paper" data-floe-input-surface>
              <div ref={mirror} class="automation-prompt-mirror" aria-hidden="true"><For each={fragments()}>{part => part.slot ? <mark data-slot={part.slot.start} data-kind={part.slot.kind} data-active={part.slot === active()?.slot}>{part.text}</mark> : part.text}</For>{'\u200b'}</div>
              <textarea id={`${hint}-editor`} ref={editor} aria-describedby={hint} aria-controls={active() ? menu : undefined} spellcheck={false} value={draft().text}
                onInput={e => update(e.currentTarget.value, e.inputType)} onClick={e => { if (e.detail === 1) openAtCaret(); }}
                onKeyDown={e => {
                  if (e.isComposing) return;
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); send(); }
                  else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); openAtCaret(); }
                  else if (active() && (e.key === 'ArrowDown' || e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); panel?.querySelector<HTMLElement>('button,input')?.focus(); }
                  else close();
                }}/>
            </div>
            <footer><span class="sr-only" id={hint}>{copy().accessibleHint}</span><Button size="sm" disabled={!draft().text.trim() || props.disabled} onClick={send}><ArrowUp size={15}/>{copy().send}</Button></footer>
          </div>
        </div>;
      }}</Show></article>
    </div>
    <Show when={active()} keyed>{field => <SurfaceAnchoredLayer anchor={field.anchor} portalScope="viewport" align="start" gap={6} onAnchorDisconnect={close} style={{ 'z-index': ENV_APP_FLOATING_LAYER.productModal }}>
      <div ref={panel} id={menu} role="group" aria-label={copy().suggestions} class="automation-slot-controls" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); editor.focus(); close(); } }}>
        <SlotControls locale={props.locale} slot={field.slot} value={draft().text.slice(field.slot.start + 1, field.slot.end - 1)} confirm={i18n.t('common.actions.confirm')}
          hasFile={!!props.selectFile} hasDirectory={!!props.selectDirectory} apply={value => replace(field.slot.start + 1, field.slot.end - 1, value)} browse={browse}/>
      </div></SurfaceAnchoredLayer>}</Show>
  </section>;
}
