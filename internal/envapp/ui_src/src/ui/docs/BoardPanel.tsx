import { createSignal, onMount, Show, type JSX } from 'solid-js';
import { Popover } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { CalendarDays, ChevronDown, Check } from 'lucide-solid';
import type { Period } from './boardEngine';
import type { Translate } from './BoardCanvas';

// Keep toolbar panels in the shell's overlay boundary, including in an embedded board.
export function BoardPanel(props: {
  label: string;
  title?: string;
  end?: boolean;
  trigger: JSX.Element;
  class: string;
  children: (close: () => void) => JSX.Element;
}) {
  // Keep the content mounted for Floe's exit animation. Reopen with a fresh
  // draft even if the previous panel has not finished fading out yet.
  const [session, start] = createSignal(0);
  let trigger!: HTMLButtonElement;
  return (
    <Popover
      onOpenChange={(visible) => {
        if (visible) start((n) => n + 1);
      }}
      placement={props.end ? 'bottom-end' : 'bottom-start'}
      ariaLabel={props.label}
      class="board-flyout"
      trigger={(binding) => (
        <button
          type="button"
          ref={trigger}
          class={props.class}
          {...binding}
          aria-label={props.label}
          title={props.title ?? props.label}
        >
          {props.trigger}
        </button>
      )}
    >
      {(close) => {
        const dismiss = () => {
          close();
          trigger.focus({ preventScroll: true });
        };
        return (
          <Show keyed when={session()}>
            {(_session) => <PanelBody close={dismiss}>{props.children(dismiss)}</PanelBody>}
          </Show>
        );
      }}
    </Popover>
  );
}
function PanelBody(props: { close: () => void; children: JSX.Element }) {
  let panel!: HTMLDivElement;
  const controls = () => Array.from(panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled'));
  onMount(() =>
    queueMicrotask(() => {
      if (panel.isConnected) controls()[0]?.focus({ preventScroll: true });
    }),
  );
  return (
    <div
      ref={panel}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          props.close();
          return;
        }
        if (e.key !== 'Tab') return;
        const items = controls();
        if (e.target === (e.shiftKey ? items[0] : items.at(-1))) {
          e.preventDefault();
          props.close();
        }
      }}
    >
      {props.children}
    </div>
  );
}
export function CalendarFilter(props: {
  t: Translate;
  field: string;
  value?: Period | null;
  current?: Period;
  set: (v?: Period | null) => void;
}) {
  const { t } = props,
    i18n = useI18n();
  const label = () => {
    const p = props.current;
    if (props.value === null) return t('sheetShowAll');
    if (!p) return t('sheetLatest');
    const formatter = new Intl.DateTimeFormat(i18n.locale(), {
      timeZone: 'UTC',
      month: 'short',
      year: 'numeric',
      day: props.value ? 'numeric' : undefined,
    });
    return props.value
      ? formatter.formatRange(new Date(p.start), new Date(p.end))
      : formatter.format(new Date(p.start));
  };
  return (
    <BoardPanel
      class="board-date"
      label={props.field}
      title={props.field + ' · ' + label()}
      trigger={
        <>
          <CalendarDays />
          <span>{label()}</span>
          <ChevronDown />
        </>
      }
    >
      {(close) => {
        const [start, from] = createSignal(props.current?.start ?? ''),
          [end, until] = createSignal(props.current?.end ?? '');
        const apply = (range?: Period | null) => {
          props.set(range);
          close();
        };
        const changed = () => start() !== (props.current?.start ?? '') || end() !== (props.current?.end ?? '');
        const valid = () =>
          /^\d{4}-\d{2}-\d{2}$/.test(start()) && /^\d{4}-\d{2}-\d{2}$/.test(end()) && end() >= start();
        return (
          <form
            class="board-calendar"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid()) apply({ start: start(), end: end() });
            }}
          >
            <strong>{props.field}</strong>
            <button type="button" aria-pressed={!changed() && props.value === undefined} onClick={() => apply()}>
              {t('sheetLatest')}
              <Show when={!changed() && props.value === undefined}>
                <Check />
              </Show>
            </button>
            <button type="button" aria-pressed={!changed() && props.value === null} onClick={() => apply(null)}>
              {t('sheetShowAll')}
              <Show when={!changed() && props.value === null}>
                <Check />
              </Show>
            </button>
            <div class="board-date-inputs">
              <label>
                {t('sheetStartDate')}
                <input
                  type="date"
                  required
                  value={start()}
                  max="9999-12-31"
                  onInput={(e) => from(e.currentTarget.value)}
                />
              </label>
              <label>
                {t('sheetEndDate')}
                <input
                  type="date"
                  required
                  value={end()}
                  min={start()}
                  max="9999-12-31"
                  onInput={(e) => until(e.currentTarget.value)}
                />
              </label>
            </div>
            <Show when={start() && end() && !valid()}>
              <small role="alert">{t('sheetInvalidDates')}</small>
            </Show>
            <button type="submit" disabled={!valid()}>
              {t('sheetApply')}
            </button>
          </form>
        );
      }}
    </BoardPanel>
  );
}
