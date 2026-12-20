import { createMemo, createSignal, For, Show } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import type { DocsWorkspace, Label } from './workspace';
import { extent, address } from './workbook';
import { refID, liveLabels, reportItems } from './sheetLinks';
import { liveSource } from './liveSource';
import { liveIcons } from './SheetReport';
import './sheetAnalysis.css';
export default function LivePicker(props: {
  w: DocsWorkspace;
  t: (l: Label) => string;
  pick: (label: string, id: string) => void;
}) {
  const { w, t } = props,
    rows = createMemo(() => w.library().filter((r) => r.spreadsheet && !r.archived));
  const [id, choose] = createSignal(rows()[0]?.id ?? '');
  const source = liveSource(w, id);
  return (
    <div class="sheets-fields sheet-live-picker">
      <select aria-label={t('sheetBook')} value={id()} onChange={(e) => choose(e.currentTarget.value)}>
        <For each={rows()}>
          {(r) => (
            <option value={r.id} selected={id() === r.id}>
              {r.title || t('sheetBlank')} · {r.id.slice(0, 8)}
            </option>
          )}
        </For>
      </select>
      <Show
        when={source.snapshot()}
        keyed
        fallback={
          <p role="status">
            {t(source.failed() ? 'sheetSourceMissing' : 'sheetBusy')}
            <Show when={source.available() && source.failed()}>
              <button type="button" class="sheet-retry" onClick={source.retry}>
                {t('retry')}
              </button>
            </Show>
          </p>
        }
      >
        {(s) => {
          const tabs = s.workbook!.sheets;
          const [index, setIndex] = createSignal(0);
          const tab = () => tabs[index()];
          const [area, setArea] = createSignal('A1:' + address(extent(tab())));
          const items = createMemo(() => reportItems(s.id, tab(), area()));
          const [selected, select] = createSignal('');
          const target = () => items().find((i) => refID(i) === selected());
          return (
            <>
              <div class="sheets-field-pair">
                <label>
                  {t('sheetTab')}
                  <select
                    aria-label={t('sheetTab')}
                    onChange={(e) => {
                      setIndex(Number(e.currentTarget.value));
                      setArea('A1:' + address(extent(tab())));
                      select('');
                    }}
                  >
                    <For each={tabs}>{(v, i) => <option value={i()}>{v.name}</option>}</For>
                  </select>
                </label>
                <label>
                  {t('sheetChartRange')}
                  <input
                    value={area()}
                    onInput={(e) => {
                      setArea(e.currentTarget.value.toUpperCase());
                      select('');
                    }}
                  />
                </label>
              </div>
              <Show when={!items().some((v) => v.kind === 'range')}>
                <p>{t('sheetSourceHint')}</p>
              </Show>
              <div class="sheet-report-items">
                <For each={items()}>
                  {(v) => {
                    const Icon = liveIcons[v.kind];
                    return (
                      <button type="button" aria-pressed={selected() === refID(v)} onClick={() => select(refID(v))}>
                        <Icon size={16} />
                        <span>{t(liveLabels[v.kind])}</span>
                        <b>{v.name}</b>
                      </button>
                    );
                  }}
                </For>
              </div>
              <p>{t('sheetLiveLimit')}</p>
              <Button
                size="sm"
                disabled={!target()}
                onClick={() => {
                  const v = target();
                  if (v) props.pick(t(liveLabels[v.kind]), refID(v));
                }}
              >
                {t('sheetAddLive')}
              </Button>
            </>
          );
        }}
      </Show>
    </div>
  );
}
