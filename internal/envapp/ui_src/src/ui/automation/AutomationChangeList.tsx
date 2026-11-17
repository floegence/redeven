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
import './automation-changes.css';
const fieldLabels: Record<string, string> = {
  title: 'workflow',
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
        <For each={props.changes}>
          {(change) => {
            const values = createMemo(() => ({
              before: text(change.before, copy().absent, copy().empty),
              after: text(change.after, copy().absent, copy().empty),
            }));
            const excerpt = createMemo(() => {
              const { before, after } = values();
              let start = 0,
                end = 0;
              while (
                start < Math.min(before.length, after.length) &&
                before[start] === after[start]
              )
                start++;
              while (
                end < Math.min(before.length, after.length) - start &&
                before[before.length - 1 - end] ===
                  after[after.length - 1 - end]
              )
                end++;
              return { start, end };
            });
            const label = () =>
              change.path
                .split('/')
                .slice(1)
                .map((key, i) => {
                  const decoded = key
                    .replaceAll('~1', '/')
                    .replaceAll('~0', '~');
                  return i === 0 && fieldLabels[decoded]
                    ? props.t(fieldLabels[decoded])
                    : decoded;
                })
                .join(' / ');
            const kind = () =>
              change.kind === 'added_dependency'
                ? copy().added
                : change.kind === 'removed_dependency'
                  ? copy().removed
                  : (copy()[
                      change.kind as
                        | 'added'
                        | 'removed'
                        | 'modified'
                        | 'moved'
                        | 'order'
                    ] ?? copy().modified);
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
                  <span class="automation-change-kind">{kind()}</span>
                </header>
                <Show when={change.from}>
                  <p class="automation-change-path">
                    {changeTargetLabel(props.definition, change.from!)} →{' '}
                    {changeTargetLabel(props.definition, change.target)}
                  </p>
                </Show>
                <div class="automation-change-values">
                  <For each={['before', 'after'] as const}>
                    {(side) => {
                      const value = () => values()[side];
                      const clipped = () => value().length > 640;
                      const content = () => {
                        const { start, end } = excerpt(),
                          v = value();
                        const from = clipped() ? Math.max(0, start - 100) : 0,
                          to = clipped()
                            ? Math.min(
                                v.length,
                                Math.max(start + 240, v.length - end + 100),
                              )
                            : v.length;
                        const boundedTo = Math.min(to, from + 640);
                        return (
                          <>
                            {from > 0 ? '…' : ''}
                            {v.slice(from, Math.min(start, boundedTo))}
                            <mark>
                              {v.slice(
                                Math.max(from, start),
                                Math.min(v.length - end, boundedTo),
                              )}
                            </mark>
                            {v.slice(Math.max(from, v.length - end), boundedTo)}
                            {boundedTo < v.length ? '…' : ''}
                          </>
                        );
                      };
                      return (
                        <section
                          class={`automation-change-${side}`}
                          aria-label={copy()[side]}
                        >
                          <span>{copy()[side]}</span>
                          <pre>{content()}</pre>
                          <Show when={clipped()}>
                            <details>
                              <summary>{copy().fullText}</summary>
                              <pre>{value()}</pre>
                            </details>
                          </Show>
                        </section>
                      );
                    }}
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
