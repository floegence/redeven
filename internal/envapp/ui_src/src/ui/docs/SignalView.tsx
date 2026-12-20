import { createMemo, Show, For } from 'solid-js';
import { useI18n } from '../i18n';
import type { seriesSignals } from './sheetSignals';
import type { Values } from './sheetAnalysis';

import type { Label } from './workspace';
export function Signals(props: {
  signals: ReturnType<typeof seriesSignals>;
  values?: Values;
  t: (key: Label) => string;
  locate?: (a: string) => void;
}) {
  const i18n = useI18n(),
    { t } = props;
  const num = createMemo(() => new Intl.NumberFormat(i18n.locale(), { maximumFractionDigits: 3 }));

  return (
    <Show when={props.signals}>
      {(s) => (
        <section class="sheet-signals">
          <Show when={s().forecast}>
            {(f) => (
              <>
                <div>
                  <span>{t('sheetForecast')}</span>
                  <small>R² {num().format(f().r2)}</small>
                </div>
                <div class="sheet-projection">
                  <For each={f().next}>{(n) => <b title={String(n)}>{num().format(n)}</b>}</For>
                </div>
              </>
            )}
          </Show>
          <Show when={s().outliers.length}>
            <div class="sheet-anomalies">
              <span>
                {t('sheetOutliers')} · {s().outliers.length}
              </span>
              <For each={s().outliers.slice(0, 8)}>
                {(a) => (
                  <Show when={props.locate} fallback={<span class="sheet-cell-tag">{a}</span>}>
                    <button type="button" title={props.values?.[a]?.value} onClick={() => props.locate?.(a)}>
                      {a}
                    </button>
                  </Show>
                )}
              </For>
            </div>
          </Show>
        </section>
      )}
    </Show>
  );
}
