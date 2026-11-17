import { For, Show, createMemo } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import type { Definition } from './api';
import type { RedevenLocale } from '../i18n';
import {
  changeTargetLabel,
  type DefinitionChange,
  type EditExpectation,
} from './definitionEdits';
import { automationEditMessages } from './automationEditMessages';
import { AutomationDiffValue } from './AutomationDiffValue';
import './automation-changes.css';
const fieldLabels: Record<string, string> = {
  title: 'workflow',
  nodes: 'canvas',
  steps: 'canvas',
  goal: 'goal',
  model: 'model',
  working_directory: 'directory',
  max_concurrent: 'concurrency',
  timeout_seconds: 'timeout',
  allow_partial: 'partial',
  kind: 'kind',
  depends_on: 'dependencies',
  instruction: 'instruction',
  tool: 'tool',
  parameters: 'parameters',
  items: 'items',
  items_from: 'itemsFrom',
  concurrency: 'concurrency',
  condition: 'condition',
  output_schema: 'outputFormat',
  references: 'flow.references',
  trigger: 'flow.trigger',
  loop: 'flow.loop',
  wait: 'flow.wait',
};
export function changeFieldLabel(path: string, t: (key: string) => string) {
  return path.split('/').slice(1).map((key, i) => {
    const decoded = key.replaceAll('~1', '/').replaceAll('~0', '~');
    return i === 0 && fieldLabels[decoded] ? t(fieldLabels[decoded]) : decoded;
  }).join(' / ');
}
function text(value: EditExpectation, absent: string, empty: string) {
  return !value.exists
    ? absent
    : value.value === ''
      ? empty
      : typeof value.value === 'string'
        ? value.value
        : (JSON.stringify(value.value, null, 2) ?? absent);
}
export function AutomationChangeList(props: {
  changes: DefinitionChange[];
  definition: Definition;
  locale: RedevenLocale;
  t: (key: string) => string;
  onLocate?: (path: string[]) => void;
}) {
  const copy = () => automationEditMessages[props.locale];
  return (
    <div class="automation-change-list">
      <Show
        when={props.changes.length}
        fallback={<p class="automation-change-empty">{copy().noChanges}</p>}
      >
        <div class="automation-change-legend" aria-hidden="true"><span>{copy().removed}</span><span>{copy().added}</span></div>
        <For each={props.changes}>
          {(change) => {
            const values = createMemo(() => ({
              before: text(change.before, copy().absent, copy().empty),
              after: text(change.after, copy().absent, copy().empty),
            }));
            const label = () => changeFieldLabel(change.path, props.t);
            return (
              <article class="automation-change" data-change-kind={change.kind}>
                <header>
                  <div>
                    <Show
                      when={props.onLocate && change.target.node_path.length}
                      fallback={
                        <strong>
                          {changeTargetLabel(props.definition, change.target)}
                        </strong>
                      }
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        class="automation-change-target"
                        title={copy().locate}
                        onClick={() =>
                          props.onLocate?.(change.target.node_path)
                        }
                      >
                        {changeTargetLabel(props.definition, change.target)}
                      </Button>
                    </Show>
                    <Show when={label()}>
                      <span class="automation-change-path">{label()}</span>
                    </Show>
                  </div>
                  <Show when={change.kind === 'moved' || change.kind === 'order'}><span class="automation-change-kind">{copy()[change.kind === 'moved' ? 'moved' : 'order']}</span></Show>
                </header>
                <Show when={change.from}>
                  <p class="automation-change-path">
                    {changeTargetLabel(props.definition, change.from!)} →{' '}
                    {changeTargetLabel(props.definition, change.target)}
                  </p>
                </Show>
                <div class="automation-change-values">
                  <For each={['before', 'after'] as const}>
                    {(side) => <section class={`automation-change-${side}`} aria-label={copy()[side]}>
                      <span class="automation-change-sign" aria-hidden="true">{side === 'before' ? '−' : '+'}</span>
                      <AutomationDiffValue before={values().before} after={values().after} side={side} fullTextLabel={copy().fullText}/>
                    </section>}
                  </For>
                </div>
              </article>
            );
          }}
        </For>
      </Show>
    </div>
  );
}
