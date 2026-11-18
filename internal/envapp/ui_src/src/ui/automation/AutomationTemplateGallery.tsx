import { batch, createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { SurfaceAnchoredLayer } from '@floegence/floe-webapp-core/ui';
import type { FlowerConversationParts } from '../../../../../flower_ui/src/FlowerSurface';
import { ArrowUpRight, Check, ChevronDown, NotebookPen, RotateCcw, Undo2 } from 'lucide-solid';
import { useI18n, type RedevenLocale } from '../i18n';
import { readUIStorageJSON, writeUIStorageJSON } from '../services/uiStorage';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { automationText } from './messages';
import { templateIDs, type TemplateID } from './automationCreationMessages';
import { automationStudioMessages } from './automationStudioMessages';
import { clearImplicitDirectory, editPrompt, instantiatePrompt, type PromptDraft, type PromptSlot } from './automationPromptDocument';
import { AutomationTemplateParameters } from './AutomationTemplateParameters';
import { AutomationTemplateArt, parameterIcons } from './AutomationTemplateArt';
import './automation-creation.css';

export type GalleryHost = {
  storageKey: string; directory: string; galleryEnabled?: boolean;
  onInputSelected?: (kind: 'file' | 'directory', path: string) => void;
  selectFile?: (dir: string, accept: (path: string) => void) => void;
  selectDirectory?: (dir: string, accept: (path: string) => void, purpose: 'prompt') => void;
};
const oldIDs = ['single', 'batch', 'refine', 'compare', 'track', 'reconcile', 'triage', 'handoff'] as const;
type DraftID = TemplateID | typeof oldIDs[number];
const isScenario = (id?: DraftID): id is TemplateID => templateIDs.some(value => value === id);
type Notebook = { drafts: Partial<Record<DraftID, PromptDraft>> };
type Binding = { active?: DraftID; free: string; draft?: PromptDraft };

export function AutomationTemplateGallery(props: GalleryHost & {
  locale: RedevenLocale; bindingKey: string; text: string; enabled: boolean; composerHost?: HTMLElement;
  replace?: FlowerConversationParts['replaceDraftText'];
}) {
  const i18n = useI18n(), copy = () => automationStudioMessages[props.locale];
  const notebookKey = `${props.storageKey}:${props.locale}:automation-prompts`, bindingKey = `${props.bindingKey}:template-selection`;
  const book = readUIStorageJSON<Notebook>(notebookKey, { drafts: {} });
  let binding = readUIStorageJSON<Binding>(bindingKey, { free: '' });
  const retained = oldIDs.filter(id => typeof book.drafts[id]?.text === 'string');
  const [active, setActive] = createSignal<DraftID>();
  const [draft, setDraft] = createSignal<PromptDraft>();
  const [beforeReset, setBeforeReset] = createSignal<PromptDraft>();
  const original = createMemo(() => { const id = active(); return isScenario(id) ? instantiatePrompt(copy(), id) : undefined; });
  const [menu, setMenu] = createSignal<{ slot: PromptSlot; button: HTMLElement; anchor?: HTMLElement; keepFocus?: boolean }>();
  const restored = new Map<DraftID, string>();
  for (const [id, saved] of Object.entries(book.drafts)) {
    const clean = clearImplicitDirectory(saved, props.directory, copy().source);
    if (clean !== saved) { restored.set(id as DraftID, saved.text); book.drafts[id as DraftID] = clean; }
  }
  if (restored.size) writeUIStorageJSON(notebookKey, book);
  let controls: HTMLDivElement | undefined, values: HTMLDivElement | undefined, revision = 0;
  const persist = (id: DraftID, next: PromptDraft) => {
    if (!isScenario(id)) { book.drafts[id] = next; writeUIStorageJSON(notebookKey, book); }
    binding.draft = next; writeUIStorageJSON(bindingKey, binding); setDraft(next);
  };
  createEffect(on(() => props.text, text => {
    const id = active(), previous = draft();
    if (id && previous && previous.text !== text) {
      revision++; setMenu(undefined); setBeforeReset(undefined); persist(id, editPrompt(previous, text));
    } else if (!id && binding.active) {
      const saved = binding.draft ?? book.drafts[binding.active];
      if (saved && (saved.text === text || !binding.draft && restored.get(binding.active) === text && props.replace?.(text, saved.text, { preserveFocus: true }))) {
        setActive(binding.active); setDraft(saved);
      }
    }
  }));
  onCleanup(() => { revision++; });
  createEffect(() => {
    const host = props.composerHost;
    if (!host) return;
    function open(event: MouseEvent | KeyboardEvent) {
      const editor = event.target;
      if (!(editor instanceof HTMLTextAreaElement) || !props.enabled || editor.value !== draft()?.text || editor.selectionStart !== editor.selectionEnd) return;
      if (event instanceof KeyboardEvent ? !(event.altKey && event.key === 'ArrowDown') : event.detail !== 1) return;
      const slot = draft()?.slots?.find(s => s.kind !== 'output' && editor.selectionStart >= s.start && editor.selectionStart < s.end);
      if (!slot) return;
      const rect = editor.getBoundingClientRect();
      const anchor = document.createElement('span');
      anchor.setAttribute('aria-hidden', 'true');
      let x: number, y: number;
      if (event instanceof MouseEvent) { x = event.clientX; y = event.clientY; }
      else {
        // A mirror measures the native textarea caret after line wrapping and scrolling.
        const mirror = document.createElement('div'), marker = document.createElement('span'), css = getComputedStyle(editor);
        Object.assign(mirror.style, { position: 'fixed', visibility: 'hidden', left: `${rect.left}px`, top: `${rect.top}px`, width: `${editor.clientWidth}px`, boxSizing: 'border-box', padding: css.padding, font: css.font, lineHeight: css.lineHeight, letterSpacing: css.letterSpacing, direction: css.direction, whiteSpace: 'pre-wrap', overflowWrap: 'break-word' });
        mirror.append(editor.value.slice(0, editor.selectionStart), marker, editor.value.slice(editor.selectionStart));
        marker.textContent = '\u200b'; document.body.append(mirror);
        const caret = marker.getBoundingClientRect(); x = caret.left - editor.scrollLeft; y = caret.bottom - editor.scrollTop; mirror.remove();
      }
      Object.assign(anchor.style, { position: 'fixed', pointerEvents: 'none', left: `${Math.max(rect.left,Math.min(rect.right,x))}px`, top: `${Math.max(rect.top,Math.min(rect.bottom,y))}px`, width:'1px', height:'1px' });
      document.body.append(anchor);
      event.preventDefault(); editor.setSelectionRange(slot.start + 1, slot.end - 1);
      setMenu({ slot, button: editor, anchor, keepFocus: event instanceof MouseEvent });
    }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && menu()) { setMenu(undefined); event.stopPropagation(); } };
    host.addEventListener('click', open); host.addEventListener('keydown', open); host.addEventListener('keydown', escape);
    onCleanup(() => { host.removeEventListener('click', open); host.removeEventListener('keydown', open); host.removeEventListener('keydown', escape); });
  });
  function showPromptStart() {
    const editor = props.composerHost?.querySelector('textarea');
    if (editor) { editor.setSelectionRange(0, 0); editor.scrollTop = 0; }
    if (values) values.scrollLeft = 0;
  }
  function pick(id?: DraftID) {
    if (!props.enabled) return;
    const text = props.text;
    const next = isScenario(id) ? instantiatePrompt(copy(), id) : id ? book.drafts[id] : { text: binding.free };
    if (!next) return;
    const undo = isScenario(id) && active() === id ? (text !== next.text ? draft() : beforeReset()) : undefined;
    const applied = batch(() => {
      if (!props.replace?.(text, next.text, { preserveFocus: !!id })) return false;
      revision++; setMenu(undefined); setBeforeReset(undo);
      binding = { active: id, free: active() ? binding.free : text };
      setActive(id);
      if (id) persist(id, next); else { writeUIStorageJSON(bindingKey, binding); setDraft(undefined); }
      return true;
    });
    if (applied) showPromptStart();
  }
  function reset() {
    const id = active(), prior = draft(), next = beforeReset() ?? original();
    if (!id || !prior || !next || !props.enabled) return;
    const applied = batch(() => {
      if (!props.replace?.(prior.text, next.text, { preserveFocus: true })) return false;
      revision++; setMenu(undefined); setBeforeReset(beforeReset() ? undefined : prior); persist(id, next);
      return true;
    });
    if (applied) showPromptStart();
  }
  function patch(slot: PromptSlot, value: string, pathType?: 'file' | 'directory') {
    const id = active(), before = draft();
    if (!props.enabled || !id || !before || !before.slots?.includes(slot) || before.text !== props.text) return;
    const text = before.text.slice(0, slot.start + 1) + value + before.text.slice(slot.end - 1);
    batch(() => {
      if (!props.replace?.(before.text, text)) return;
      if (pathType && slot.kind !== 'output') props.onInputSelected?.(pathType, value);
      const next = editPrompt(before, text);
      if (pathType) next.slots = next.slots?.map(s => s.start === slot.start ? { ...s, pathType } : s);
      revision++; persist(id, next); setMenu(undefined); setBeforeReset(undefined);
    });
  }
  function browse(slot: PromptSlot, type: 'file' | 'directory') {
    const token = ++revision, value = props.text.slice(slot.start + 1, slot.end - 1);
    const parent = slot.pathType === 'file' || slot.kind === 'file';
    const dir = value.startsWith('/') ? parent ? value.slice(0, value.lastIndexOf('/')) || '/' : value : props.directory;
    const accept = (path: string) => { if (path && token === revision) patch(slot, path, type); };
    setMenu(undefined);
    if (type === 'file') props.selectFile?.(dir, accept); else props.selectDirectory?.(dir, accept, 'prompt');
  }
  createEffect(() => {
    const current = menu(); if (!current) return;
    if (current.anchor) {
      const dismiss = (event: Event) => { if (!controls?.contains(event.target as Node)) setMenu(undefined); };
      document.addEventListener('scroll', dismiss, true); window.addEventListener('resize', dismiss);
      onCleanup(() => { current.anchor?.remove(); document.removeEventListener('scroll', dismiss, true); window.removeEventListener('resize', dismiss); });
    }
    const outside = (e: Event) => { if (!controls?.contains(e.target as Node) && !current.button.contains(e.target as Node)) setMenu(undefined); };
    document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', outside, true);
    onCleanup(() => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', outside, true); });
  });
  return <>
    <div ref={values} class="automation-template-values">
      <For each={draft()?.slots?.filter(slot => slot.kind !== 'output')}>{slot => { const Icon = parameterIcons[slot.kind]; return <button type="button" data-parameter={slot.kind} data-offset={slot.start} aria-expanded={menu()?.slot === slot}
        onClick={e => setMenu(menu()?.slot === slot ? undefined : { slot, button: e.currentTarget })}><Icon size={13}/><span>{props.text.slice(slot.start + 1, slot.end - 1)}</span><ChevronDown size={11}/></button>; }}</For>
    </div>
    <section class="automation-template-shelf" aria-label={copy().library}>
      <header><h3>{copy().library}</h3><Show when={active()}><div class="automation-recipe-actions">
        <Show when={isScenario(active()) && (beforeReset() || draft()?.text !== original()?.text) && active() as TemplateID}>{id => <button type="button" onClick={reset}
          aria-label={`${automationText(props.locale, beforeReset() ? 'undo' : 'restore')}: ${copy().recipes[id()][0]}`} title={`${automationText(props.locale, beforeReset() ? 'undo' : 'restore')}: ${copy().recipes[id()][0]}`}>
          <Show when={beforeReset()} fallback={<RotateCcw size={14}/>}><Undo2 size={14}/></Show></button>}</Show>
        <button type="button" onClick={() => pick()}><NotebookPen size={14}/>{copy().freeDraft}</button>
      </div></Show></header>
      <div class="automation-recipe-grid"><For each={templateIDs}>{id => <button class="automation-recipe-card" type="button" data-recipe={id} aria-pressed={active() === id} disabled={!props.enabled} onClick={() => pick(id)}>
        <AutomationTemplateArt id={id}/><span class="automation-recipe-caption"><strong>{copy().recipes[id][0]}</strong><Show when={active() === id} fallback={<ArrowUpRight size={14}/>}><Check size={14}/></Show></span><small>{copy().recipes[id][1]}</small>
      </button>}</For></div>
      <Show when={retained.length}><details class="automation-retained-prompts"><summary>{copy().retained}</summary><For each={retained}>{id =>
        <button type="button" aria-pressed={active() === id} disabled={!props.enabled} onClick={() => pick(id)}><NotebookPen size={14}/><span>{(active() === id ? draft()?.text : book.drafts[id]?.text) || copy().freeDraft}</span></button>
      }</For></details></Show>
    </section>
    <Show when={menu()} keyed>{m => <SurfaceAnchoredLayer anchor={m.anchor ?? m.button} align="start" portalScope="viewport" onAnchorDisconnect={() => setMenu(undefined)} gap={5} style={{'z-index': ENV_APP_FLOATING_LAYER.productModal}}>
      <div ref={el => { controls = el; if (!m.keepFocus) queueMicrotask(() => el.querySelector('button')?.focus({preventScroll:true})); }} class="automation-slot-controls" role="group" aria-label={props.text.slice(m.slot.start+1,m.slot.end-1)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(undefined); m.button.focus({preventScroll:true}); } }}>
        <AutomationTemplateParameters locale={props.locale} slot={m.slot} value={props.text.slice(m.slot.start+1,m.slot.end-1)} confirm={i18n.t('common.actions.confirm')} hasFile={!!props.selectFile} hasDirectory={!!props.selectDirectory}
          apply={value => patch(m.slot, value)} browse={type => browse(m.slot, type)}/>
      </div></SurfaceAnchoredLayer>}</Show>
  </>;
}
