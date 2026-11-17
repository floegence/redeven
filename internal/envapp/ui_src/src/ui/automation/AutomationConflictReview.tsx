import { For, Show } from 'solid-js';
import { Check, Circle } from 'lucide-solid';
import { Button } from '@floegence/floe-webapp-core/ui';
import type { Definition } from './api';
import type { RedevenLocale } from '../i18n';
import { changeTargetLabel, type DefinitionChange, type EditExpectation } from './definitionEdits';
import { automationActionMessages } from './automationActionMessages';
import { automationEditMessages } from './automationEditMessages';
import { changeFieldLabel } from './AutomationChangeList';
import './automation-review.css';
export type ReviewChoice = { target: DefinitionChange['target']; path: string; use: string };
export const reviewKey = (change: Pick<DefinitionChange, 'target' | 'path'>) => JSON.stringify([change.target.node_path, change.target.member ?? null, change.path]);
export function AutomationConflictReview(props: {
  conflicts: DefinitionChange[]; choices: ReviewChoice[]; draft: Definition; saved: Definition;
  locale: RedevenLocale; t: (key: string) => string; disabled: boolean;
  onChoose: (changes: DefinitionChange[], use: string) => void;
}) {
  const copy = () => automationActionMessages[props.locale];
  const edits = () => automationEditMessages[props.locale];
  const chosen = (change: DefinitionChange) => props.choices.find(choice => reviewKey(choice) === reviewKey(change))?.use;
  function value(expectation: EditExpectation, change: DefinitionChange, definition: Definition) {
    if (!expectation.exists) return edits().absent;
    const v = expectation.value;
    if (change.kind === 'order' && Array.isArray(v)) return v.map(id => changeTargetLabel(definition, change.path === '/nodes' || change.path === '/steps' ? { node_path: [...change.target.node_path, String(id)] } : { ...change.target, member: { collection: change.path === "/items" ? "items" : "references", id: String(id) } })).join(' → ');
    if (typeof v === 'string') return v || edits().empty;
    if (v && typeof v === 'object' && !Array.isArray(v) && !change.path) {
      const member = v as Record<string, unknown>;
      return [member.title ?? member.label ?? member.id, member.instruction ?? member.value].filter(Boolean).join('\n');
    }
    return JSON.stringify(v, null, 2) ?? edits().absent;
  }
  return <section class="automation-review-choices">
    <div class="automation-review-bulk"><Button variant="ghost" size="sm" disabled={props.disabled} onClick={() => props.onChoose(props.conflicts, 'draft')}>{copy().allDraft}</Button><Button variant="ghost" size="sm" disabled={props.disabled} onClick={() => props.onChoose(props.conflicts, 'saved')}>{copy().allSaved}</Button></div>
    <For each={props.conflicts}>{(change, index) => <article class="automation-review-choice" data-review-key={reviewKey(change)} data-resolved={!!chosen(change)} tabIndex={-1} aria-label={`${changeTargetLabel(props.draft, change.target)} · ${changeFieldLabel(change.path, props.t) || edits().modified}`}>
      <header><span class="automation-review-number">{index() + 1}</span><div><strong>{changeTargetLabel(props.draft, change.target)}</strong><span>{change.kind === 'order' ? edits().order : changeFieldLabel(change.path, props.t) || edits().modified}</span></div><Show when={chosen(change)}><Check size={14} aria-label={copy().selected}/></Show></header>
      <div class="automation-review-options"><For each={['saved', 'draft'] as const}>{side => {
        const expectation = () => side === 'saved' ? change.before : change.after;
        const text = () => value(expectation(), change, side === 'saved' ? props.saved : props.draft);
        return <section data-selected={chosen(change) === side}>
          <button type="button" aria-pressed={chosen(change) === side} disabled={props.disabled} onClick={() => props.onChoose([change], side)}><Show when={chosen(change) === side} fallback={<Circle size={15}/>}><Check size={15}/></Show>{side === 'saved' ? copy().savedValue : copy().draftValue}</button>
          <p>{text().length > 360 ? `${text().slice(0, 360)}…` : text()}</p>
          <Show when={text().length > 360 || expectation().value && typeof expectation().value === 'object' && change.kind !== 'order'}><details><summary>{edits().fullText}</summary><pre>{typeof expectation().value === 'string' ? expectation().value as string : JSON.stringify(expectation().value, null, 2)}</pre></details></Show>
        </section>;
      }}</For></div>
    </article>}</For>
  </section>;
}
