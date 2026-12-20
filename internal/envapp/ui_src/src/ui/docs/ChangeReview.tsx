import { createMemo, createSignal, For, Show, type JSX } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { diffWordsWithSpace } from 'diff';
import type { Label } from './workspace';
import type { ReviewPart } from './documentText';

export function Diff(props: { before: string; after: string }) {
  const chunks = createMemo(() => {
    const { before, after } = props;
    return (
      (before.length + after.length <= 16000 &&
        diffWordsWithSpace(before, after, { maxEditLength: 240, timeout: 15 })) || [
        { removed: true, added: false, value: before },
        { removed: false, added: true, value: after },
      ]
    );
  });
  return (
    <div class="docs-diff">
      <For each={chunks()}>
        {(part) => (part.added ? <ins>{part.value}</ins> : part.removed ? <del>{part.value}</del> : part.value)}
      </For>
    </div>
  );
}

// A review is mounted for exactly one returned plan. Decisions are staged so
// the final confirmation creates one revision and is safe to cancel until then.
export function ChangeReview(props: {
  parts: ReviewPart[];
  disabled: boolean;
  t: (key: Label) => string;
  apply: (selected: number[]) => void;
  actions?: (selected: () => number[]) => JSX.Element;
}) {
  const { parts, t } = props;
  const indices = parts.flatMap((p, i) => (p.after === undefined ? [] : [i]));
  const [selected, setSelected] = createSignal(new Set(indices));
  const all = () => selected().size === indices.length;
  const ordered = createMemo(() => indices.filter((i) => selected().has(i)));
  return (
    <div class="docs-review">
      <Show when={indices.length > 1}>
        <div class="docs-review-count">
          <span role="status">
            {t('selected')} · {selected().size} / {indices.length}
          </span>
          <button type="button" disabled={props.disabled} onClick={() => setSelected(new Set(all() ? [] : indices))}>
            {t(all() ? 'clearAll' : 'selectAll')}
          </button>
        </div>
      </Show>
      <div class="docs-changes">
        <For each={indices}>
          {(index, n) => {
            const part = parts[index];
            const label = () => (part.title ? t('docTitle') : t('change')) + ' ' + (n() + 1);
            return (
              <section class="docs-change" data-selected={selected().has(index)}>
                <Show when={indices.length > 1}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected().has(index)}
                      disabled={props.disabled}
                      onChange={(event) => {
                        const next = new Set(selected());
                        if (event.currentTarget.checked) next.add(index);
                        else next.delete(index);
                        setSelected(next);
                      }}
                    />
                    <span>{label()}</span>
                  </label>
                </Show>
                <Show when={indices.length === 1 && part.title}>
                  <strong>{t('docTitle')}</strong>
                </Show>
                <Diff before={part.before} after={part.after!} />
              </section>
            );
          }}
        </For>
      </div>
      <Show when={props.actions && !all() && selected().size > 0}>
        <p class="docs-review-note">{t('partialNote')}</p>
      </Show>
      <div class="docs-controls">
        {props.actions?.(ordered)}
        <Button size="sm" disabled={props.disabled || !selected().size} onClick={() => props.apply(ordered())}>
          {t(all() ? 'accept' : 'applySelected')}
        </Button>
      </div>
    </div>
  );
}
