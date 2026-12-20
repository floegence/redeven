import { For, Show } from 'solid-js';
import { ChevronDown } from 'lucide-solid';
import { colors } from './SheetFormats';
import type { GridRule } from './gridRules';
import type { Label } from './workspace';
const optionColors = [3, 5, 1, 7, 2, 6, 4].map((i) => colors[i]);
export function SheetControl(props: {
  rule: GridRule;
  value: string;
  address: string;
  active: boolean;
  editable: boolean;
  t: (label: Label) => string;
  activate: () => void;
  commit: (value: string) => void;
}) {
  const color = () => optionColors[(props.rule.args?.indexOf(props.value) ?? -1) % optionColors.length];
  return (
    <Show
      when={props.rule.kind === 'check'}
      fallback={
        <>
          <select
            class="sheets-choice"
            tabIndex={props.active ? 0 : -1}
            aria-label={props.t('sheetList') + ' · ' + props.address}
            value={props.value}
            data-filled={!!props.value}
            style={{ '--choice': color() }}
            disabled={!props.editable}
            onFocus={props.activate}
            onChange={(e) => {
              props.commit(e.currentTarget.value);
              e.currentTarget.value = props.value;
            }}
          >
            <option value="">—</option>
            <For each={props.rule.args}>{(v) => <option value={v}>{v}</option>}</For>
          </select>
          <ChevronDown class="sheets-choice-arrow" size={13} />
        </>
      }
    >
      <input
        type="checkbox"
        class="sheets-check"
        aria-label={props.t('sheetCheck') + ' · ' + props.address}
        tabIndex={props.active ? 0 : -1}
        disabled={!props.editable}
        checked={props.value === 'TRUE'}
        onChange={(e) => {
          props.commit(e.currentTarget.checked ? 'TRUE' : 'FALSE');
          e.currentTarget.checked = props.value === 'TRUE';
        }}
      />
    </Show>
  );
}
