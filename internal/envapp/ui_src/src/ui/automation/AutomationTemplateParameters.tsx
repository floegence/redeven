import { createSignal, Show } from 'solid-js';
import { CalendarDays, Check, ChevronRight, Clock, FileText, FolderOpen, Layers, ListOrdered, Play } from 'lucide-solid';
import type { RedevenLocale } from '../i18n';
import { automationText } from './messages';
import { automationStudioMessages } from './automationStudioMessages';
import { dailyAt, type PromptSlot } from './automationPromptDocument';
const numbers = (pattern: string, n: string) => pattern.replace('{n}', n);

export function AutomationTemplateParameters(props: {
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
