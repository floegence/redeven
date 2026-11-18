import type { TemplateID } from './automationCreationMessages';
import type { automationStudioMessages } from './automationStudioMessages';

type Copy = typeof automationStudioMessages['en-US'];
export type SlotKind = 'schedule' | 'source' | 'directory' | 'file' | 'output' | 'execution';
export type PromptSlot = { kind: SlotKind; start: number; end: number; pathType?: 'file' | 'directory' };
export type PromptDraft = { text: string; slots?: PromptSlot[] };
export const dailyAt = (copy: Copy, time: string) => `${copy.daily.replace('{time}', time)} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`;

export function instantiatePrompt(copy: Copy, template: TemplateID): PromptDraft {
  const values: Record<SlotKind, string> = {
    schedule: template === 'research' || template === 'pricing' ? dailyAt(copy, '09:00') : copy.manual,
    source: copy.source, directory: copy.source, file: copy.file, output: copy.output,
    execution: copy.parallel.replace('{n}', '4'),
  };
  let text = '', cursor = 0;
  const slots: PromptSlot[] = [], body = copy.recipes[template][2];
  for (const match of body.matchAll(/\{(\w+)\}/g)) {
    const kind = match[1] as SlotKind;
    if (!(kind in values)) throw new Error(`Unknown automation prompt field: ${kind}`);
    text += body.slice(cursor, match.index);
    const start = text.length;
    text += `[${values[kind]}]`;
    slots.push({ kind, start, end: text.length });
    cursor = match.index + match[0].length;
  }
  return { text: text + body.slice(cursor), slots };
}

// Earlier notebooks inserted the picker root without recording a user choice.
export function clearImplicitDirectory(draft: PromptDraft, directory: string, label: string): PromptDraft {
  return [...(draft.slots ?? [])].reverse().reduce((current, slot) => {
    if (!directory || slot.pathType || !['source', 'directory'].includes(slot.kind) || current.text.slice(slot.start, slot.end) !== `[${directory}]`) return current;
    return editPrompt(current, current.text.slice(0, slot.start + 1) + label + current.text.slice(slot.end - 1));
  }, draft);
}

// Track the original bracket pairs across a native text edit. Brackets in paths or pasted prose are literal.
export function editPrompt(previous: PromptDraft, text: string): PromptDraft {
  const before = previous.text;
  let start = 0, oldEnd = before.length, newEnd = text.length;
  while (start < oldEnd && start < newEnd && text[start] === before[start]) start++;
  while (oldEnd > start && newEnd > start && text[newEnd - 1] === before[oldEnd - 1]) { newEnd--; oldEnd--; }
  const delta = newEnd - oldEnd;
  const slots = (previous.slots ?? []).flatMap(slot => {
    if (slot.end <= start) return [slot];
    if (slot.start >= oldEnd) return [{ ...slot, start: slot.start + delta, end: slot.end + delta }];
    if (slot.start < start && oldEnd < slot.end) return [{ ...slot, end: slot.end + delta }];
    return [];
  });
  return { text, slots };
}
